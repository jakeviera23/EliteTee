import { Link } from "react-router-dom";

export function Footer() {
  return (
    <footer className="footer">
      <div className="layout footer-inner">
        <div className="footer-brand">
          <p className="footer-copy">© EliteTee</p>
          <p className="footer-tagline">
            A private network for golfers at home and on the road.
          </p>
          <p className="footer-contact">
            Questions? Contact us at{" "}
            <a href="mailto:membership@elitetee.club">membership@elitetee.club</a>
          </p>
          <p className="footer-legal">
            <Link to="/terms">Terms of Use</Link>
            <span aria-hidden="true"> · </span>
            <Link to="/privacy">Privacy Policy</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
