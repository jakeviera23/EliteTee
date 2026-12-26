import { Link } from "react-router-dom";
import type { MouseEvent } from "react";
import { photos } from "../assets/photos";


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
  return (
    <section className="hero-cinematic" aria-labelledby="hero-heading">
      <img
        className="hero-cinematic-bg"
        src={photos.heroCoastal}
        alt="Golfer on a coastal fairway overlooking the ocean"
        loading="eager"
        decoding="async"
        fetchPriority="high"
        style={{ objectFit: "cover", objectPosition: "center" }}
      />
      <div className="hero-cinematic-overlay" aria-hidden />
      <div className="hero-cinematic-inner layout">
        <div className="hero-cinematic-copy">
          <p className="hero-cinematic-eyebrow">Private golf membership</p>
          <h1 id="hero-heading" className="hero-cinematic-title">
            Find your next group. Plan your next round.
          </h1>
          <p className="hero-cinematic-desc">
            Meet golfers where you play, compare courses through member reviews, and build a golf trip around your dates.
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
      </div>
    </section>
  );
}
