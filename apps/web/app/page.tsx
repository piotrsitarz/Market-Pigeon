import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import React from "react";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Market Pigeon — Evidence-first intelligence for Robinhood Chain",
  description:
    "Discover Robinhood Chain launches through verified identity, provenance and onchain evidence.",
};

// Reviewed historical presentation sample; no query or current-chain claim.
const sampleAddress = "0x6c6b290C84eFe7531b76BeAc4623Dc4A6CfcFa1B";
const sampleRoute = `/tokens/4663/${sampleAddress}`;
const sampleFactory = "0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e";
const navigation = [
  { label: "Product", href: "#product" },
  { label: "Why evidence", href: "#evidence" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Early Preview", href: "#early-preview" },
];

function Wordmark() {
  return (
    <Link href="/" className={styles.wordmark} aria-label="Market Pigeon home">
      <Image src="/brand/market-pigeon-lockup.svg" alt="Market Pigeon" width={1332} height={251} />
    </Link>
  );
}

function Arrow() {
  return <span aria-hidden="true">↗</span>;
}

function SampleAddress({ value = sampleAddress }: { value?: string }) {
  return <code className={styles.address}>{value}</code>;
}

function VerifiedEvidence() {
  return <span className={styles.verified}>Verified evidence</span>;
}

function HeroPreview() {
  return (
    <figure className={styles.heroPreview} aria-label="Discovery to X-Ray product preview">
      <figcaption className={styles.previewCaption}>
        <span>From discovery to evidence</span>
        <span>Reviewed historical sample</span>
      </figcaption>
      <div className={styles.previewWindow}>
        <div className={styles.windowBar}>
          <span>Discovery</span>
          <span className={styles.mono}>Robinhood Chain / 4663</span>
        </div>
        <div className={styles.launchRecord}>
          <div className={styles.recordTop}>
            <span className={styles.label}>Canonical token</span>
            <VerifiedEvidence />
          </div>
          <SampleAddress />
          <div className={styles.recordMeta}>
            <span>Pons V2</span>
            <span>Block 67363698</span>
          </div>
        </div>
      </div>
      <div className={styles.previewConnector}>Follow the identity</div>
      <div className={`${styles.previewWindow} ${styles.xrayWindow}`}>
        <div className={styles.windowBar}>
          <span>Token X-Ray</span>
          <span className={styles.mono}>Persisted facts</span>
        </div>
        <dl className={styles.heroFacts}>
          <div>
            <dt>Identity</dt>
            <dd>Chain + token address</dd>
          </div>
          <div>
            <dt>Provenance</dt>
            <dd>Source · deployer · curve</dd>
          </div>
          <div>
            <dt>Evidence</dt>
            <dd>Block · transaction · log</dd>
          </div>
        </dl>
        <p className={styles.previewNote}>
          Canonical at verification. Verification describes evidence, not token safety.
        </p>
      </div>
    </figure>
  );
}

export default function HomePage() {
  return (
    <div className={styles.home}>
      <a className={styles.skipLink} href="#main-content">
        Skip to content
      </a>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.navigation}`}>
          <Wordmark />
          <nav className={styles.navLinks} aria-label="Public navigation">
            {navigation.map(({ label, href }) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </nav>
          <Link className={styles.navCta} href="/discovery" prefetch={false}>
            Explore Discovery <Arrow />
          </Link>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Evidence-first intelligence for Robinhood Chain</p>
            <h1 id="hero-title">
              Know what&apos;s
              <br />
              behind the <span className={styles.heroEmphasis}>token.</span>
            </h1>
            <p className={styles.lead}>
              Discover Robinhood Chain launches through verified identity, provenance and onchain
              evidence — then inspect what&apos;s behind each token with X-Ray.
            </p>
            <div className={styles.actions}>
              <Link className={styles.primaryCta} href="/discovery" prefetch={false}>
                Explore Discovery <Arrow />
              </Link>
              <Link className={styles.secondaryCta} href={sampleRoute} prefetch={false}>
                Open an X-Ray <Arrow />
              </Link>
            </div>
            <ul className={styles.trustStrip} aria-label="Product status">
              <li>Robinhood Chain</li>
              <li>Read-only</li>
              <li>Early Preview</li>
            </ul>
          </div>
          <HeroPreview />
        </section>
        <section
          id="product"
          className={`${styles.container} ${styles.section}`}
          aria-labelledby="product-title"
        >
          <p className={styles.eyebrow}>01 / The product</p>
          <h2 id="product-title" className={styles.sectionTitle}>
            <span>Market data tells you what moved.</span>
            <br />
            <span className={styles.brandText}>Market Pigeon</span> shows you what you&apos;re
            looking at.
          </h2>
          <div className={styles.productGrid}>
            <article className={styles.productBlock}>
              <div className={styles.productCopy}>
                <p className={styles.label}>Discovery</p>
                <h3>Discover verified launches.</h3>
                <p>
                  Browse persisted launch records with canonical token identity, source, deployer,
                  curve and verification evidence.
                </p>
                <Link className={styles.textLink} href="/discovery" prefetch={false}>
                  Explore Discovery <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className={styles.productVisual}>
                <p className={styles.visualHeading}>Discovery / Reviewed sample</p>
                <dl className={styles.sampleFacts}>
                  <div>
                    <dt>Token · Chain 4663</dt>
                    <dd>
                      <SampleAddress />
                    </dd>
                  </div>
                  <div>
                    <dt>Source</dt>
                    <dd>Pons V2</dd>
                  </div>
                  <div>
                    <dt>Block</dt>
                    <dd>
                      <code>67363698</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Verification</dt>
                    <dd>
                      <VerifiedEvidence />
                      <small>Canonical at verification</small>
                    </dd>
                  </div>
                </dl>
                <p className={styles.previewNote}>A persisted launch record, not a live feed.</p>
              </div>
            </article>
            <article className={styles.productBlock}>
              <div className={styles.productCopy}>
                <p className={styles.label}>X-Ray</p>
                <h3>Inspect the evidence behind a launch.</h3>
                <p>
                  Open a canonical token identity and trace its reviewed source, launch provenance
                  and persisted chain evidence.
                </p>
                <Link className={styles.textLink} href={sampleRoute} prefetch={false}>
                  Open an X-Ray <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className={styles.productVisual}>
                <p className={styles.visualHeading}>Token X-Ray / Reviewed sample</p>
                <dl className={styles.sampleFacts}>
                  <div>
                    <dt>Canonical identity · Chain 4663</dt>
                    <dd>
                      <SampleAddress />
                    </dd>
                  </div>
                  <div>
                    <dt>Source deployment · Pons V2</dt>
                    <dd>
                      <SampleAddress value={sampleFactory} />
                    </dd>
                  </div>
                  <div>
                    <dt>Chain evidence</dt>
                    <dd>
                      Launch block <code>67363698</code>
                    </dd>
                  </div>
                </dl>
                <p className={styles.previewNote}>
                  Trace the source. Inspect the launch. Read the evidence.
                </p>
              </div>
            </article>
          </div>
        </section>
        <section id="evidence" className={styles.evidenceSection} aria-labelledby="evidence-title">
          <div className={`${styles.container} ${styles.evidenceGrid}`}>
            <div>
              <p className={styles.eyebrow}>02 / Why evidence</p>
              <h2 id="evidence-title" className={styles.thesisTitle}>
                <span>
                  Names can be copied.
                  <br />
                  Tickers can be copied.
                  <br />
                  Narratives can be copied.
                </span>
                <br />
                Identity shouldn&apos;t be guessed.
              </h2>
            </div>
            <div className={styles.evidenceCopy}>
              <p>
                Market Pigeon starts from canonical onchain identity and reviewed provenance instead
                of trusting labels, metadata or narratives.
              </p>
              <ul className={styles.vocabulary} aria-label="Evidence vocabulary">
                {[
                  "Chain ID",
                  "Token address",
                  "Source",
                  "Deployment",
                  "Deployer",
                  "Curve",
                  "Evidence",
                ].map((field, index) => (
                  <li key={field}>
                    <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                    {field}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
        <section
          id="how-it-works"
          className={`${styles.container} ${styles.section}`}
          aria-labelledby="how-title"
        >
          <p className={styles.eyebrow}>03 / From chain to context</p>
          <h2 id="how-title" className={styles.sectionTitle}>
            How Market Pigeon works
          </h2>
          <ol className={styles.flow} aria-label="Product evidence flow">
            {[
              "Robinhood Chain",
              "Reviewed source",
              "Verified chain evidence",
              "Persisted facts",
              "Discovery + X-Ray",
            ].map((step, index) => (
              <li key={step}>
                <span className={styles.flowIndex}>0{index + 1}</span>
                <span>{step}</span>
                {index < 4 && (
                  <span className={styles.flowArrow} aria-hidden="true">
                    →
                  </span>
                )}
              </li>
            ))}
          </ol>
          <div className={styles.explanations}>
            <div>
              <h3>Reviewed source</h3>
              <p>Known deployment and protocol generation.</p>
            </div>
            <div>
              <h3>Verified evidence</h3>
              <p>Launch evidence is checked before it becomes product data.</p>
            </div>
            <div>
              <h3>Persisted facts</h3>
              <p>Normal product reads do not depend on a live RPC response.</p>
            </div>
            <div>
              <h3>Product context</h3>
              <p>
                Discovery and X-Ray expose reviewed application fields rather than persistence
                internals.
              </p>
            </div>
          </div>
        </section>
        <section
          className={`${styles.container} ${styles.principleSection}`}
          aria-labelledby="principle-title"
        >
          <div>
            <p className={styles.eyebrow}>Our principle</p>
            <h2 id="principle-title" className={styles.sectionTitle}>
              Evidence first.
              <br />
              Scores later.
            </h2>
          </div>
          <div className={styles.principleCopy}>
            <p>
              Market Pigeon does not invent a confidence number and ask you to trust it. We start
              with identity, provenance and observable evidence. Intelligence should be explainable.
            </p>
            <ul className={styles.principles}>
              <li>No anonymous identity</li>
              <li>No invented safety score</li>
              <li>No hidden AI verdict</li>
            </ul>
          </div>
        </section>
        <section
          id="early-preview"
          className={`${styles.container} ${styles.section}`}
          aria-labelledby="preview-title"
        >
          <div className={styles.earlyPreview}>
            <div>
              <p className={styles.eyebrow}>04 / Available today</p>
              <h2 id="preview-title" className={styles.sectionTitle}>
                Early Preview
              </h2>
              <p>
                Market Pigeon is currently validating its first Robinhood Chain intelligence
                workflows with Pons V2 as the first reviewed source.
              </p>
            </div>
            <div>
              <ul className={styles.previewStatus}>
                <li>Robinhood Chain</li>
                <li>Pons V2 — first reviewed source</li>
                <li>Discovery + X-Ray</li>
                <li>Read-only</li>
              </ul>
              <p className={styles.qualification}>
                Coverage is intentionally limited and does not represent complete or real-time
                Robinhood Chain activity.
              </p>
            </div>
          </div>
        </section>
        <section
          className={`${styles.container} ${styles.feedback}`}
          aria-labelledby="feedback-title"
        >
          <p className={styles.eyebrow}>Built around your research</p>
          <h2 id="feedback-title" className={styles.sectionTitle}>
            Help shape what comes next.
          </h2>
          <p className={styles.feedbackCopy}>
            If you trade or build on Robinhood Chain, we want to know what you check before trusting
            a launch — and what still takes too many tools to understand.
          </p>
          <p className={styles.feedbackQuestion}>
            What would make you keep Market Pigeon open while trading?
          </p>
          <div className={styles.actions}>
            <Link className={styles.primaryCta} href="/discovery" prefetch={false}>
              Explore the product <Arrow />
            </Link>
            <div className={styles.socialUnavailable}>
              <span>Follow Market Pigeon on X</span>
              <small>Account link coming soon</small>
            </div>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <Wordmark />
          <nav aria-label="Footer navigation">
            <Link href="/discovery" prefetch={false}>
              Discovery
            </Link>
            <Link href={sampleRoute} prefetch={false}>
              X-Ray sample
            </Link>
            <a href="#product">Product</a>
            <a href="#evidence">Why evidence</a>
            <a href="#early-preview">Early Preview</a>
          </nav>
          <p>Independent early-stage project. Read-only. Not financial advice.</p>
        </div>
      </footer>
    </div>
  );
}
