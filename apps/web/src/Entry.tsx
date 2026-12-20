import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { punctuation } from "./ascii.js";
import { particleText } from "./particleText.js";
import "./entry.css";

export const repository = "https://github.com/Man9sua/Zecfault";
export const startPath = "/start";
const sessionKey = "zecfault:entered";
const name = "ZecFault";
const small = window.matchMedia(
  "(max-width: 767px), (pointer: coarse) and (max-height: 540px) and (max-width: 960px)",
);
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

function useMedia(mq: MediaQueryList) {
  return useSyncExternalStore(
    (fn) => {
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => mq.matches,
  );
}
function arrived() {
  if (window.location.pathname !== "/") return true;
  try {
    return sessionStorage.getItem(sessionKey) === "yes";
  } catch {
    return false;
  }
}

type IntroPhase = "typing" | "ready" | "leaving" | "moving";

export function Entry({ navigation, children }: { navigation: ReactNode; children: ReactNode }) {
  const phone = useMedia(small);
  const instant = useMedia(reduced);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [entered, setEntered] = useState(arrived);
  const [intro, setPhase] = useState<IntroPhase>("typing");
  const inside = entered && pathname !== startPath;
  const phase = inside ? "inside" : intro;
  const title = useRef<HTMLHeadingElement>(null);
  const graphic = useRef<HTMLPreElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const from = useRef<DOMRect>(null);
  const openWorkspace = useCallback(() => {
    setEntered(true);
    if (pathname === startPath) navigate("/", { replace: true });
  }, [navigate, pathname]);

  useEffect(() => {
    if (phone) return;
    if (!inside) {
      document.title = "Start";
      window.scrollTo(0, 0);
      return;
    }
    setPhase("typing");
    try {
      sessionStorage.setItem(sessionKey, "yes");
    } catch {}
    if (from.current) document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true });
    from.current = null;
  }, [inside, phone]);

  useLayoutEffect(() => {
    if (phone || phase !== "typing") return;
    if (instant) {
      setPhase("ready");
      return;
    }
    const word = title.current,
      art = graphic.current;
    if (!word || !art) return;
    let start: number | undefined,
      raf = 0,
      length = -1,
      tick = -1;
    function draw(now: number) {
      if (!word || !art) return;
      start ??= now;
      const elapsed = now - start;
      const chars = Math.min(name.length, Math.floor(elapsed / 116));
      if (chars !== length) {
        length = chars;
        word.textContent = name.slice(0, chars);
      }
      const step = Math.floor(elapsed / 32);
      if (step !== tick) {
        tick = step;
        art.textContent = punctuation.frame(elapsed);
      }
      if (elapsed >= punctuation.last && chars === name.length) {
        art.textContent = punctuation.done;
        setPhase("ready");
      } else raf = requestAnimationFrame(draw);
    }
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [phone, phase, instant]);

  useEffect(() => {
    if (phone || instant || phase !== "ready" || !graphic.current) return;
    return particleText(graphic.current);
  }, [phone, phase, instant]);

  useLayoutEffect(() => {
    if (phase !== "leaving") return;
    if (phone || instant) {
      openWorkspace();
      return;
    }
    const timer = window.setTimeout(() => {
      if (dock.current) from.current = dock.current.getBoundingClientRect();
      setPhase("moving");
    }, 165);
    return () => window.clearTimeout(timer);
  }, [phase, phone, instant, openWorkspace]);
  useLayoutEffect(() => {
    if (phase !== "moving") return;
    const el = dock.current,
      first = from.current;
    if (phone || instant || !el || !first) {
      openWorkspace();
      return;
    }
    const end = el.getBoundingClientRect();
    const button = {
      width: `${first.width}px`,
      height: `${first.height}px`,
      borderColor: "var(--red)",
      backgroundColor: "var(--bg)",
    };
    const anim = el.animate(
      [
        {
          ...button,
          transform: `translateY(${first.top - end.top}px)`,
          easing: "cubic-bezier(.36,0,.72,.48)",
        },
        { ...button, transform: "translateY(0px)", offset: 0.51 },
        {
          ...button,
          offset: 0.58,
          easing: "cubic-bezier(.2,.75,.24,1)",
        },
        { width: "100%", height: "var(--nav-height)" },
      ],
      { duration: 780, fill: "both" },
    );
    anim.onfinish = openWorkspace;
    return () => {
      anim.onfinish = null;
      anim.cancel();
    };
  }, [phase, phone, instant, openWorkspace]);

  if (phone)
    return <main className="desktop-only">Sorry, this application currently only for dekstop</main>;
  function enter() {
    if (phase !== "ready" || !dock.current) return;
    from.current = dock.current.getBoundingClientRect();
    if (instant) openWorkspace();
    else setPhase("leaving");
  }
  return (
    <div className="shell" data-phase={phase}>
      {!inside && (
        <div className="splash">
          <div className="composition">
            <div className="word-box">
              <h1 ref={title} aria-label={name}>
                {phase === "typing" ? "" : name}
              </h1>
            </div>
            <pre ref={graphic} className="punctuation" aria-hidden="true">
              {phase === "typing" ? "" : punctuation.done}
            </pre>
          </div>
        </div>
      )}
      <div className="dock" ref={dock}>
        {inside
          ? navigation
          : phase !== "typing" && (
              <button
                className="start"
                type="button"
                aria-label="START"
                disabled={phase !== "ready"}
                onClick={enter}
              >
                <span aria-hidden="true">START</span>
              </button>
            )}
      </div>
      {(phase === "ready" || phase === "leaving") && (
        <a
          className="repository"
          href={repository}
          aria-label="ZecFault on GitHub"
          title="ZecFault on GitHub"
          target="_blank"
          rel="noopener noreferrer"
          inert={phase !== "ready"}
        >
          <img src="/github.svg" width="30" height="30" alt="" />
        </a>
      )}
      {inside && children}
    </div>
  );
}
