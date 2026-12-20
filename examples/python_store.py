"""Minimal loopback merchant bridge for the ZecFault 1.0 base contract.
Run with Python 3.11. The process owns only disposable test orders.
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit, parse_qs
from uuid import uuid4, UUID
import json
import sys

stores = {}
methods = ("createInvoice", "getInvoice", "deliverTestPaymentEvidence",
           "collectControlledLogs", "resetTestEnvironment", "isolatedRuns", "confirmationUpdates")


def uuid(value):
    if str(UUID(value)) != value:
        raise ValueError()
    return value


def amount(value):
    if not isinstance(value, str) or str(int(value)) != value or not 0 <= int(value) <= 2100000000000000:
        raise ValueError()
    return int(value)


class Order:
    def __init__(self, bill):
        self.bill = bill
        self.due = amount(bill["expectedAmountZat"])
        self.events = ["created"]
        self.replies = []
        self.state = "CREATED"
        self.reason = "CREATED"
        self.sequence = 0
        self.output = None

    def record(self, state, reason):
        self.state, self.reason = state, reason
        return False

    def receive(self, result):
        self.events.append("payment" if result["ok"] else "error")
        if self.output:
            return False
        if not result["ok"]:
            cause = result["cause"]
            return self.record("UNKNOWN", cause if cause in
                               ("TIMEOUT", "DISCONNECTED", "MALFORMED", "HTTP_503") else "MISSING_RECEIPT")
        if result["sequence"] < self.sequence:
            return False
        self.sequence = result["sequence"]
        height = result["height"]
        depth = result["confirmations"]
        if not height or not result["canonical"] or depth < self.bill["minConfirmations"]:
            return self.record("PENDING", "LOW_DEPTH")
        if not result["indexed"] or height > result["scan"] or result["tip"] != height + depth - 1:
            return self.record("PENDING", "WALLET_BEHIND")
        r = result.get("receipt")
        if not r:
            return self.record("UNKNOWN", "MISSING_RECEIPT")
        if (result["network"] != "testnet" or result["txNetwork"] != "testnet"
                or result["reference"] != "invoice-1" or result.get("memo") != self.bill.get("memo")
                or r["address"] != self.bill["address"] or r["txid"] != result["txid"]
                or result["transparent"] or r["pool"] != "sapling"
                or not 0 <= r["index"] < result["outputCount"] or amount(r["amountZat"]) != self.due):
            return self.record("PENDING", "INVALID_RECEIPT")
        self.output = (r["txid"], r["pool"], r["index"])
        self.record("CONFIRMED", "SETTLED")
        return True

    def snapshot(self):
        paid = bool(self.output)
        payment = {"CREATED": "UNSEEN", "PENDING": "OBSERVED"}.get(self.state, self.state)
        return dict(invoice=self.state, payment=payment, reason=self.reason,
                    verified=paid, credits=int(paid), fulfillments=int(paid),
                    expectedAmountZat=str(self.due), creditedAmountZat=str(self.due if paid else 0),
                    ledger="POSTED" if paid else "EMPTY")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, **data):
        invoice = data.get("invoiceId")
        order = stores.get(data.get("runId"), {}).get(invoice)
        if order and "accepted" in data:
            order.replies.append(dict(invoiceId=invoice, event=order.events[-1], accepted=data["accepted"]))
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def dispatch(self):
        url = urlsplit(self.path)
        if (self.headers.get("Origin") or self.headers.get("X-ZecFault-Environment") != "test"
                or self.headers.get("Host") != "127.0.0.1:" + str(self.server.server_port)
                or not url.path.startswith("/zecfault/")):
            return self.send(403, error="TEST_ONLY")
        op = url.path.removeprefix("/zecfault/")
        if self.command == "GET":
            if op == "health":
                return self.send(200, status="ready", application="Python Shop", environment="test",
                                 protocolVersion="1.0", syntheticOnly=True, fulfillment="stub")
            if op == "capabilities":
                return self.send(200, protocolVersion="1.0", capabilities=dict.fromkeys(methods, True))
            run = uuid(parse_qs(url.query)["runId"][0])
            orders = stores.get(run, {})
            if op == "logs":
                rows = [dict(invoiceId=k, event=e) for k, order in orders.items() for e in order.events]
                replies = [r for order in orders.values() for r in order.replies]
                return self.send(200, runId=run, logs=rows, responses=replies)
            if op.startswith("invoice/"):
                key = uuid(op.split("/")[1])
                if key in orders:
                    return self.send(200, runId=run, invoiceId=key, **orders[key].snapshot())
                return self.send(404, error="INVOICE_UNKNOWN")
        else:
            n = int(self.headers["Content-Length"])
            if not 0 < n <= 32768:
                raise ValueError()
            data = json.loads(self.rfile.read(n))
            run = uuid(data["runId"])
            if data["provenance"] != "SYNTHETIC":
                raise ValueError()
            if op == "reset":
                stores.pop(run, None)
                return self.send(200, runId=run, reset=True)
            if op == "invoice":
                if data["network"] != "testnet" or run in stores:
                    return self.send(200, runId=run, accepted=False, injected=[])
                key = str(uuid4())
                order = Order(data)
                stores[run] = {key: order}
                fields = [k for k in ("memo", "credential", "secret") if order.bill.get(k)]
                return self.send(200, runId=run, accepted=True, invoiceId=key, injected=fields)
            if op == "payment":
                key = uuid(data["invoiceId"])
                event = uuid(data["eventId"])
                order = stores[run][key]
                accepted = order.receive(data["result"])
                return self.send(200, runId=run, invoiceId=key, eventId=event, accepted=accepted)
        self.send(404, error="UNKNOWN")

    def do_GET(self):
        try:
            self.dispatch()
        except (KeyError, ValueError, TypeError, IndexError, AttributeError):
            self.send(400, error="INVALID_REQUEST")

    do_POST = do_GET


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv)>1 else 4103), Handler) as server:
        print(server.server_port, flush=True)
        server.serve_forever()
