import { useEffect, useState } from "react";

const benefits = [
  ["Find your group", "Search by destination or shared interest. Message a golfer near home or someone who knows the area you’re visiting."],
  ["Fill a tee time", "Share the date, course and number of open spots. Work out the details in private."],
  ["Read the course notes", "Compare firsthand reviews and photos, explore the map and save courses for later."],
  ["Plan with Ask EliteTee", "Give the AI assistant your destination and dates to start a shortlist. Confirm availability with the course."],
  ["Build relationships", "A regular fourball can lead to a mentor, a referral or a future colleague. Ask before talking business."],
  ["Keep it private", "Share plans inside the approved community. You can block a member or report a concern."],
];

export function Privileges() {
  return (
    <section id="privileges" className="club-guide" aria-labelledby="privileges-title">
      <div className="layout">
        <p className="section-eyebrow">Inside the club</p>
        <h2 id="privileges-title">The privileges of membership</h2>
        <dl className="club-benefits">
          {benefits.map(([title, copy]) => (
            <div key={title}><dt>{title}</dt><dd>{copy}</dd></div>
          ))}
        </dl>
        <a href="#faq">Membership questions ↓</a>
        <a href="#apply">Apply for membership →</a>
      </div>
    </section>
  );
}

export function ClubSnapshot() {
  return (
    <aside className="club-snapshot" aria-label="December 2026 community snapshot">
      <div className="layout">
        <p>From the clubhouse <small>December 2026</small></p>
        <span><strong>40</strong> founding members in the directory</span>
        <span><strong>38</strong> round notes shared</span>
        <span><strong>14</strong> with photos</span>
      </div>
    </aside>
  );
}

const questions = [
  ["Who can apply?", "Golfers aged 18 and over who enjoy the game and want to play with others. Tell us where you play and what you’d like to contribute."],
  ["Do I need a private club or a handicap?", "You can list a public course or wherever you play most. A handicap is optional."],
  ["What does it cost?", "Membership is $40 USD per month after approval. Applying is free and creates no subscription. Green fees, guest fees and travel are separate."],
  ["What happens after I apply?", "We review applications individually and follow up by email. If approved, you’ll receive an invitation to set up your account."],
  ["Is EliteTee open to golfers worldwide?", "Yes. Golfers worldwide can apply. Our community already includes golfers from Sweden, Australia, the United States and the United Kingdom. Before your next trip, share your dates, ask which course locals would play again and invite a member to join you."],
  ["Does membership include private course access?", "Each club sets its own guest rules and fees. EliteTee helps golfers connect. A membership does not guarantee access, a host or a tee time."],
];

export function MembershipFAQ() {
  return (
    <section id="faq" className="club-guide club-faq" aria-labelledby="faq-title">
      <div className="layout">
        <header>
          <p className="section-eyebrow">Before you apply</p>
          <h2 id="faq-title">Membership questions</h2>
        </header>
        <div>
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
          <a href="mailto:membership@elitetee.club">membership@elitetee.club</a>
        </div>
      </div>
    </section>
  );
}

export function AppStoreBadge() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/ios-availability", { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (data?.available === true) setAvailable(true); })
      .catch(() => { /* Web access remains available if the lookup fails. */ });
    return () => controller.abort();
  }, []);

  return available ? (
    <a className="club-download" href="https://apps.apple.com/app/id6812534625">
      <img src="https://tools.applemediaservices.com/api/badges/download-on-the-app-store/black/en-us"
        alt="Download EliteTee Club on the App Store" width="150" height="50" />
    </a>
  ) : null;
}
