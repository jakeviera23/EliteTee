import { useState } from "react";
import "./membership-preview.css";

const scenarios = [
  {
    label: "Find a game",
    title: "Your Saturday fourball.",
    text: "You’ve just moved to West Palm Beach. A group needs one more for an early tee time. You send a message, walk 18 and make plans for next Saturday.",
    image: "/images/saturday-walk.webp",
    kicker: "Game request",
    name: "West Palm Beach",
    rows: ["Saturday morning · 18 holes", "Three players looking for a fourth", "Prefer an early start and a walking round."],
    action: "Preview a reply",
    sample: "Just moved here and I love an early walk. Is that spot still open?"
  },
  {
    label: "Plan a trip",
    title: "Two golf days in Scotland.",
    text: "Give Ask EliteTee a destination and a preference. Choose from the courses it finds, change the order and add tentative dates to your calendar.",
    image: "/images/courses/st-andrews.png",
    kicker: "Trip planner",
    name: "Fife, Scotland",
    rows: ["Two days · Links golf", "Day 1 · St Andrews, New Course", "Day 2 · Crail, Balcomie Links"],
    action: "Preview a question",
    sample: "Which links courses in Fife have members reviewed? I’m looking for two rounds near St Andrews."
  },
  {
    label: "Choose a course",
    title: "What’s worth the drive?",
    text: "Explore the course map, read firsthand notes where available and save a shortlist. Ask someone who’s played there what they’d do differently.",
    image: "/images/elitetee-coast-aerial.png",
    kicker: "Course research",
    name: "Mornington Peninsula, Australia",
    rows: ["Compare · Links courses", "Check · Member photos and reviews", "Save · Add favorites to your bucket list"],
    action: "Preview a message",
    sample: "I’m visiting Melbourne from Stockholm in March. If you had one day on the Mornington Peninsula, which course would you play again?"
  },
  {
    label: "Beyond the round",
    title: "A round leads to a project.",
    text: "Over 18 holes, you learn what someone does and how they approach a challenge. When there’s a fit, a conversation can lead to a referral, a paid project or a business partnership.",
    image: "/images/elitetee-clubhouse-sunset.png",
    kicker: "After the round",
    name: "A charity outing",
    rows: ["On the course · Meet a photographer", "Over lunch · Talk about your fundraiser", "Afterward · Ask about rates and availability"],
    action: "Preview a follow-up",
    sample: "Great playing with you Saturday. We’re looking for a photographer for our May outing. Would you be open to sending over your portfolio and rates?"
  }
];

export function PortalProductPreview() {
  const [selected, select] = useState(0);
  const [expanded, expand] = useState(false);
  const item = scenarios[selected]!;
  return (
    <section id="society" className="et-public-demo" aria-labelledby="example-title">
      <div className="layout">
        <p className="section-eyebrow">Inside EliteTee</p>
        <h2 id="example-title">Where can a round take you?</h2>
        <div className="et-demo-switch" role="group" aria-label="Membership examples">
          {scenarios.map((example,index) =>
            <button key={example.label} type="button" aria-pressed={selected===index}
              onClick={()=>{select(index);expand(false);}}>{example.label}</button>)}
        </div>
        <div id="feed-preview" className="et-demo-stage" aria-live="polite">
          <div className="et-demo-scene" style={{backgroundImage:'linear-gradient(0deg,#071e19fa,#071e1999 62%,#071e1914),url("'+item.image+'")'}}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </div>
          <div id="discover-preview" className="et-demo-paper">
            <small>Example · {item.kicker}</small>
            <h3>{item.name}</h3>
            <ul>{item.rows.map(row=><li key={row}>{row}</li>)}</ul>
            <button type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
              {expanded ? "Close example" : item.action} {expanded ? "−" : "+"}
            </button>
            {expanded && <blockquote>“{item.sample}”</blockquote>}
          </div>
        </div>
        <p className="et-demo-note">Illustrative scenarios. The “Find a game” image is AI-generated. Member activity varies by location. Confirm fees, guest policies and tee times with each course.</p>
        <a href="#apply" className="et-demo-apply">Apply for membership →</a>
      </div>
    </section>
  );
}
