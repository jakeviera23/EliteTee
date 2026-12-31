import { Link } from "react-router-dom";
import { useState, type MouseEvent } from "react";
import { photos } from "../assets/photos";


const views = [
  { label: "The coast", src: photos.heroCoastal },
  { label: "The fairway", src: photos.coastAerial },
  { label: "The clubhouse", src: photos.clubhouseEveningLuxury },
];

function scrollToApply(event: MouseEvent<HTMLAnchorElement>) {
  if (window.location.pathname !== "/") return;

  event.preventDefault();
  const target = document.getElementById("apply");
  if (target) {
    target.scrollIntoView({ block: "start" });
    window.history.pushState(null, "", "#apply");
  }
}

export function Hero() {
  const [view, setView] = useState(views[0]!);
  return (
    <section className="hero-cinematic" aria-labelledby="hero-heading">
      <img
        className="hero-cinematic-bg"
        src={view.src}
        alt=""
        loading="eager"
        decoding="async"
        fetchPriority="high"
        style={{ objectFit: "cover", objectPosition: "center" }}
      />
      <div className="hero-cinematic-overlay" aria-hidden />
      <div className="hero-cinematic-inner layout">
        <div className="hero-cinematic-copy">
          <p className="hero-cinematic-eyebrow">A global golf society</p>
          <h1 id="hero-heading" className="hero-cinematic-title">
            Find your next group. <em>Plan your next round.</em>
          </h1>
          <p className="hero-cinematic-desc">
            Meet golfers close to home and around the world. Get firsthand course advice, find a fourth or plan a round before you land.
          </p>
          <div className="hero-actions hero-cinematic-actions">
            <a href="/#apply" className="btn-hero btn-hero--primary" onClick={scrollToApply}>
              Apply for membership
            </a>
            <a href="#society" className="btn-hero btn-hero--ghost">See how it works</a>
          </div>
          <p className="hero-cinematic-note">
            Already a member? <Link to="/login" style={{color:"inherit",textDecoration:"underline"}}>Sign in</Link>
          </p>
        </div>
        <div className="club-views" role="group" aria-label="Choose a golf photograph">
          {views.map((scene) => (
            <button key={scene.src} type="button" aria-pressed={view === scene}
              onClick={() => setView(scene)} aria-label={scene.label}>
              <img src={scene.src} alt="" width="72" height="48" decoding="async" fetchPriority="low" />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
