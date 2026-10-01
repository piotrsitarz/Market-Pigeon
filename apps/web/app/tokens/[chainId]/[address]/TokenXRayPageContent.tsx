import React from "react";

import type { TokenXRayDto, TokenXRayLookupResult } from "../../../../lib/token-xray/tokenXRay";

type TokenXRayPageContentProps = {
  result: TokenXRayLookupResult;
};

function Field({
  label,
  children,
  technical = false,
}: {
  label: string;
  children: React.ReactNode;
  technical?: boolean;
}) {
  return (
    <div className={`xray-field${technical ? " xray-field-technical" : ""}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Address({ value }: { value: string }) {
  return (
    <code className="xray-address" title={value}>
      {value}
    </code>
  );
}

function QuoteAsset({ quoteAsset }: { quoteAsset: TokenXRayDto["launch"]["quoteAsset"] }) {
  if (quoteAsset.kind === "native") {
    return <span>Native asset</span>;
  }

  return (
    <span>
      ERC-20 on chain {quoteAsset.chainId} <Address value={quoteAsset.address} />
    </span>
  );
}

function PageState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="xray-page">
      <div className="xray-shell">
        <p className="xray-eyebrow">Market Pigeon</p>
        <section className="xray-state" aria-labelledby="xray-state-title">
          <p className="xray-kicker">Token X-Ray</p>
          <h1 id="xray-state-title">{title}</h1>
          <p>{children}</p>
        </section>
      </div>
    </section>
  );
}

function InvalidInput({
  reason,
}: {
  reason: Extract<TokenXRayLookupResult, { kind: "invalid_input" }>["reason"];
}) {
  const message =
    reason === "invalid_address"
      ? "Use a non-zero, checksummed or valid hexadecimal token address."
      : reason === "unsupported_chain"
        ? "This chain is not supported by the first X-Ray read slice."
        : "Use a positive, whole-number chain ID.";

  return <PageState title="Invalid token lookup">{message}</PageState>;
}

function FoundToken({ token }: { token: TokenXRayDto }) {
  return (
    <section className="xray-page">
      <div className="xray-shell">
        <header className="xray-header">
          <p className="xray-eyebrow">Market Pigeon</p>
          <p className="xray-kicker">Token X-Ray</p>
          <h1>Evidence-first token record</h1>
          <p className="xray-intro">
            Persisted launch provenance for the canonical token identity. No metadata, market data,
            or live chain request is used for this view.
          </p>
        </header>

        <div className="xray-grid">
          <section className="xray-card xray-card-primary" aria-labelledby="identity-title">
            <h2 id="identity-title">Identity</h2>
            <dl>
              <Field label="Chain ID">{token.identity.chainId}</Field>
              <Field label="Token address">
                <Address value={token.identity.address} />
              </Field>
            </dl>
          </section>

          <section className="xray-card" aria-labelledby="source-title">
            <h2 id="source-title">Source</h2>
            <dl>
              <Field label="Protocol">{token.source.protocol}</Field>
              <Field label="Generation">{token.source.generation}</Field>
              <Field label="Factory address">
                <Address value={token.source.factoryAddress} />
              </Field>
            </dl>
          </section>

          <section className="xray-card" aria-labelledby="launch-title">
            <h2 id="launch-title">Launch</h2>
            <dl>
              <Field label="Deployer">
                <Address value={token.launch.deployerAddress} />
              </Field>
              <Field label="Curve">
                <Address value={token.launch.curveAddress} />
              </Field>
              <Field label="Quote asset">
                <QuoteAsset quoteAsset={token.launch.quoteAsset} />
              </Field>
            </dl>
          </section>

          <section
            className="xray-card xray-card-verification"
            aria-labelledby="verification-title"
          >
            <h2 id="verification-title">Verification</h2>
            <dl>
              <Field label="Disposition">{token.verification.disposition}</Field>
              <Field label="Canonical at verification">
                <span className="xray-status">Canonical at verification</span>
                <span className="xray-help">
                  Recorded when this evidence was verified; it is not a claim of current
                  canonicality.
                </span>
              </Field>
              <Field label="Finality policy">{token.verification.finalityPolicy}</Field>
              <Field label="Adapter version">{token.verification.adapterVersion}</Field>
              <Field label="ABI version">{token.verification.abiVersion}</Field>
              <Field label="Derivation version">{token.verification.derivationVersion}</Field>
            </dl>
          </section>

          <section className="xray-card xray-card-evidence" aria-labelledby="evidence-title">
            <h2 id="evidence-title">Chain evidence</h2>
            <dl>
              <Field label="Block number">{token.evidence.blockNumber}</Field>
              <Field label="Block hash" technical>
                <Address value={token.evidence.blockHash} />
              </Field>
              <Field label="Transaction hash" technical>
                <Address value={token.evidence.transactionHash} />
              </Field>
              <Field label="Log index">{token.evidence.logIndex}</Field>
              <Field label="Emitter">
                <Address value={token.evidence.emitterAddress} />
              </Field>
            </dl>
          </section>
        </div>
      </div>
    </section>
  );
}

export function TokenXRayPageContent({ result }: TokenXRayPageContentProps) {
  switch (result.kind) {
    case "found":
      return <FoundToken token={result.token} />;
    case "invalid_input":
      return <InvalidInput reason={result.reason} />;
    case "not_found":
      return (
        <PageState title="Token not found">
          No eligible verified launch evidence was found for this canonical token identity.
        </PageState>
      );
    case "ambiguous":
      return (
        <PageState title="Token record requires review">
          More than one eligible launch interpretation exists, so Market Pigeon has not selected
          one.
        </PageState>
      );
  }
}
