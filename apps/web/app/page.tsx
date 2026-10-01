import { PigeonShell } from "./components/PigeonShell";
import Link from "next/link";

export default function HomePage() {
  return (
    <PigeonShell>
      <section className="product-home" aria-labelledby="home-title">
        <div className="product-home-signal" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <header className="product-home-intro">
          <p className="page-kicker">Pigeon OS / system entry</p>
          <h1 id="home-title">Market Pigeon</h1>
          <p>
            Evidence-first intelligence for Robinhood Chain. Verify what is known, preserve what
            supports it, and keep uncertainty explicit.
          </p>
        </header>

        <section className="product-home-entry" aria-label="Product entry points">
          <div className="product-entry-heading">
            <p className="section-label">Product surfaces</p>
            <span>Read-only system</span>
          </div>
          <div className="product-entry-grid">
            <Link className="product-entry-card product-entry-card-link" href="/discovery">
              <span className="product-entry-index">01</span>
              <strong>Discovery</strong>
              <small>Visual foundation for reviewed launch records.</small>
            </Link>
            <div
              className="product-entry-card"
              aria-label="Token X-Ray requires a canonical token record"
            >
              <span className="product-entry-index">02</span>
              <strong>Token X-Ray</strong>
              <small>Available from a canonical token record.</small>
            </div>
          </div>
        </section>
      </section>
    </PigeonShell>
  );
}
