import { photos } from "../assets/photos";
import { modernGolfer } from "../data/content";

export function ModernGolfer() {
  return (
    <section
      id="modern-golfer"
      className="section section--compact modern-golfer"
      aria-labelledby="modern-golfer-heading"
    >
      <div className="layout club-story">
        <div className="club-portraits" aria-hidden="true">
          <img src={photos.clubhouseSunsetLuxury} alt="" loading="lazy" />
          <img src={photos.teeCloseupLuxury} alt="" loading="lazy" />
        </div>
        <header className="section-intro section-intro--compact modern-golfer-intro">
          <p className="section-eyebrow">The EliteTee story</p>
          <h2 id="modern-golfer-heading">{modernGolfer.title}</h2>
          <p className="section-lead modern-golfer-lead">{modernGolfer.lead}</p>
          <p className="modern-golfer-copy">{modernGolfer.description}</p>

        </header>
      </div>
    </section>
  );
}
