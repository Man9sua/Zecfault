import type { Network, Transaction } from "../../shared/src/index.js";

export interface InvoiceInput {
  network: Network;
  address: string;
  amountZat: number;
  memo?: string;
}
export interface InvoiceView {
  state: "CREATED" | "PENDING" | "CONFIRMED" | "EXPIRED" | "UNKNOWN";
  credits: number;
  creditedZat: number;
}
export type Evidence =
  | {
      source: "FIXTURE";
      network: Network;
      transaction: Transaction;
      receipt?: { txid: string; pool: "sapling"; index: number; address: string; amountZat: number };
    }
  | { source: "UNAVAILABLE" };

type Result<T> = T | Promise<T>;
export interface Checkout {
  create(input: InvoiceInput): Result<{ accepted: boolean; id?: string }>;
  status(id: string): Result<InvoiceView>;
  submit(id: string, evidence: Evidence): Result<{ accepted: boolean }>;
  capture(): Result<{ logs: unknown[]; responses: unknown[] }>;
}
export type CheckoutFactory = (controls: {
  syntheticSecret?: string;
  customer?: string;
  confirmMarker?: (marker: string) => void;
  minConfirmations: number;
}) => Checkout;

export const minimum = 3;
export const amount = 100000;
