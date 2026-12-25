import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../Shell";
import { Logo } from "../ui";

/** The steps of the story. Each one matches a state in story/world.ts, in the same order. */
const STEPS: { title: string; text: string; proof?: [string, string] }[] = [
  { title: "Name a trade and a city", text: "Try gyms in Houston. LeadLens opens each listing on Google Maps, keeps the address, phone number and website, and drops the duplicates." },
  { title: "It reads each website", text: "This example shop calls its home page “Home”. That title is the headline people see in search results.", proof: ["Page title", "“Home”, 4 characters"] },
  { title: "It checks the pictures", text: "Screen readers need a written description of every image. Here, two out of three have none.", proof: ["Images without a description", "2 of 3"] },
  { title: "It tries the phone", text: "Without one line of setup, a phone shows a shrunken desktop page that people have to zoom and drag.", proof: ["meta[name=viewport]", "not found"] },
  { title: "Turn the page over: there’s your message", text: "The draft only mentions what was measured. Suggestions written by AI are kept separate, and any without a measurement behind them are removed." },
];

const LIMITS: [string, string][] = [
  ["You press send", "LeadLens never sends a message. You review, edit and send every draft yourself."],
  ["Unknown isn’t bad", "If a site is down or blocks automated visits, the lead says so. It is not marked as weak."],
  ["Closed doors stay closed", "It follows robots.txt and does not try to pass logins or verification pages."],
];

export default function Landing() {
  const { data } = useAuth();
  const to = data?.user ? "/app" : "/login";
  const label = data?.user ? "Open dashboard" : data?.needs_setup ? "Set up LeadLens" : "Sign in";
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), story = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "off">("loading");

  useEffect(() => {
    let stop: (() => void) | undefined, left = false;
    // The 3D part loads after the words, so the page can be read straight away.
    const fonts = Promise.all(['700 20px "Geologica Variable"', '600 20px "Instrument Sans Variable"'].map((f) => document.fonts.load(f))).catch(() => {});
    Promise.all([import("../story/world"), fonts]).then(([world]) => {
      if (left) return;
      stop = world.mount(canvas.current!, stage.current!, story.current!, () => {
        // The graphics chip dropped the scene. Start again twice, then settle for the still picture.
        if (left) return;
        setState(run < 2 ? "loading" : "off");
        if (run < 2) setRun(run + 1);
      });
      setState("ready");
    }).catch((e) => { console.warn("The 3D scene could not start.", e); if (!left) setState("off"); });
    return () => { left = true; stop?.(); };
  }, [run]);

  return (
    <div className="land">
      <main>
        <div className="story" ref={story}>
          <header className="land-top">
            <Link className="brand" to="/"><Logo />LeadLens</Link>
            <nav aria-label="Main"><Link className="btn btn-primary" to={to}>{label}</Link></nav>
          </header>
          <div className={`stage ${state}`} ref={stage}>
            <canvas key={run} ref={canvas} role="img" aria-label="A white scale model of a small city. Through a large lens it appears in its real materials, with the problems of each business’s website labelled." />
            {state === "off" && <div className="stage-still"><Logo /></div>}
          </div>
          <section className="step">
            <div className="copy">
              <h1>Find the businesses that need a better website</h1>
              <p>LeadLens finds them on Google Maps, checks each website, and drafts a message based on what it measured.</p>
              <div className="row"><Link className="btn btn-primary big" to={to}>{label}</Link><span className="cue"><ArrowDown aria-hidden="true" />Scroll to look closer</span></div>
            </div>
          </section>
          {STEPS.map((s) => (
            <section className="step" key={s.title}>
              <div className="copy">
                <h2>{s.title}</h2>
                <p>{s.text}</p>
                {s.proof && <dl className="proof"><dt>{s.proof[0]}</dt><dd>{s.proof[1]}</dd></dl>}
              </div>
            </section>
          ))}
          <section className="step last">
            <div className="copy">
              <h2>Now point it at your city</h2>
              <Link className="btn btn-primary big" to={to}>{label}</Link>
            </div>
          </section>
        </div>
        <section className="limits" aria-label="What LeadLens leaves to you">
          {LIMITS.map(([title, text]) => <div key={title}><h2>{title}</h2><p>{text}</p></div>)}
        </section>
      </main>
      <footer className="land-foot">
        <span>LeadLens, a final year project in BS Artificial Intelligence</span><span>SZABIST University, Karachi</span>
      </footer>
    </div>
  );
}
