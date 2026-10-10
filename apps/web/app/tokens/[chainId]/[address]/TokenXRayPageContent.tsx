import React from "react";
import Link from "next/link";

import type { TokenXRayDto, TokenXRayLookupResult } from "../../../../lib/token-xray/tokenXRay";
import { evidenceExplorerUrl } from "../../../../lib/presentation/explorer";
import {
  sourceGenerationLabel,
  sourceProtocolLabel,
} from "../../../../lib/presentation/sourceLabels";
import { CopyEvidenceValue } from "../../../components/CopyEvidenceValue";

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

function EvidenceValue({
  value,
  label,
  chainId,
  kind = "address",
}: {
  value: string;
  label: string;
  chainId: number;
  kind?: "address" | "tx" | "block";
}) {
  const explorerUrl = evidenceExplorerUrl(chainId, kind, value);
  return (
    <div className="xray-evidence-value">
      <code className="xray-address" title={value}>
        {value}
      </code>
      <div className="xray-value-actions">
        <CopyEvidenceValue value={value} label={label} />
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={`View ${label.toLowerCase()} on Robinhood Chain explorer (opens in a new tab)`}
          >
            Explorer <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>
    </div>
  );
}

function QuoteAsset({ quoteAsset }: { quoteAsset: TokenXRayDto["launch"]["quoteAsset"] }) {
  if (quoteAsset.kind === "native") {
    return <span>Native asset</span>;
  }

  return (
    <>
      <span>ERC-20 on chain {quoteAsset.chainId}</span>
      <EvidenceValue
        value={quoteAsset.address}
        label="Quote token address"
        chainId={quoteAsset.chainId}
      />
    </>
  );
}

function Breadcrumb() {
  return (
    <nav className="xray-breadcrumb" aria-label="Breadcrumb">
      <ol>
        <li>
          <Link href="/" prefetch={false}>
            Home
          </Link>
        </li>
        <li>
          <Link href="/discovery" prefetch={false}>
            Discovery
          </Link>
        </li>
        <li aria-current="page">X-Ray</li>
      </ol>
    </nav>
  );
}

function PageState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="xray-page">
      <div className="xray-shell">
        <Breadcrumb />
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
  const sourceLabel = `${sourceProtocolLabel(token.source.protocol)} ${sourceGenerationLabel(token.source.generation)}`;
  const quoteLabel = token.launch.quoteAsset.kind === "native" ? "Native quote" : "ERC-20 quote";
  const summary = `Token ${shortAddress(token.identity.address)} was launched by ${shortAddress(token.launch.deployerAddress)} through the reviewed ${sourceLabel} deployment with ${token.launch.quoteAsset.kind === "native" ? "a native" : "an ERC-20"} quote. Launch evidence was recorded at block ${token.evidence.blockNumber} and was canonical at verification.`;

  return (
    <section className="xray-page">
      <div className="xray-shell">
        <Breadcrumb />
        <header className="xray-header">
          <p className="xray-eyebrow">Market Pigeon</p>
          <p className="xray-kicker">Token X-Ray</p>
          <h1>Verified {sourceLabel} launch</h1>
          <p className="xray-summary">{summary}</p>
          <ul className="xray-context" aria-label="Record context" role="list">
            <li>Robinhood Chain / {token.identity.chainId}</li>
            <li>
              {sourceProtocolLabel(token.source.protocol)} /{" "}
              {sourceGenerationLabel(token.source.generation)}
            </li>
            <li>{quoteLabel}</li>
            <li className="xray-context-verified">Verified evidence</li>
          </ul>
          <p className="xray-intro">
            Limited historical coverage; this read-only record does not describe current chain state
            or token safety. Canonicality refers to verification time.
          </p>
        </header>

        <section className="xray-trail" aria-labelledby="trail-title">
          <h2 id="trail-title">Evidence trail</h2>
          <ol role="list">
            <li>
              <h3>Token</h3>
              <p>
                <code>{shortAddress(token.identity.address)}</code>
              </p>
              <small>Chain {token.identity.chainId}</small>
            </li>
            <li>
              <h3>Reviewed source</h3>
              <p>{sourceLabel}</p>
              <small>
                Factory <code>{shortAddress(token.source.factoryAddress)}</code>
              </small>
            </li>
            <li>
              <h3>Launch</h3>
              <p>
                Deployer <code>{shortAddress(token.launch.deployerAddress)}</code>
              </p>
              <small>{quoteLabel}</small>
            </li>
            <li>
              <h3>Chain evidence</h3>
              <p>Block {token.evidence.blockNumber}</p>
              <small>Transaction-linked · Log {token.evidence.logIndex}</small>
            </li>
            <li>
              <h3>Verification</h3>
              <p className="xray-status">Verified evidence</p>
              <small>Canonical at verification</small>
            </li>
          </ol>
        </section>

        <div className="xray-grid">
          <section className="xray-card xray-card-primary" aria-labelledby="identity-title">
            <h2 id="identity-title">Identity</h2>
            <dl>
              <Field label="Chain ID">{token.identity.chainId}</Field>
              <Field label="Token address">
                <EvidenceValue
                  value={token.identity.address}
                  label="Token address"
                  chainId={token.identity.chainId}
                />
              </Field>
            </dl>
          </section>

          <section className="xray-card xray-card-launch" aria-labelledby="launch-title">
            <h2 id="launch-title">Launch provenance</h2>
            <dl>
              <Field label="Protocol">{sourceProtocolLabel(token.source.protocol)}</Field>
              <Field label="Generation">{sourceGenerationLabel(token.source.generation)}</Field>
              <Field label="Factory address">
                <EvidenceValue
                  value={token.source.factoryAddress}
                  label="Factory address"
                  chainId={token.identity.chainId}
                />
              </Field>
              <Field label="Deployer">
                <EvidenceValue
                  value={token.launch.deployerAddress}
                  label="Deployer address"
                  chainId={token.identity.chainId}
                />
              </Field>
              <Field label="Curve">
                <EvidenceValue
                  value={token.launch.curveAddress}
                  label="Curve address"
                  chainId={token.identity.chainId}
                />
              </Field>
              <Field label="Quote asset">
                <QuoteAsset quoteAsset={token.launch.quoteAsset} />
              </Field>
            </dl>
          </section>

          <section className="xray-card xray-card-evidence" aria-labelledby="evidence-title">
            <h2 id="evidence-title">Chain evidence</h2>
            <dl>
              <Field label="Block number">{token.evidence.blockNumber}</Field>
              <Field label="Block hash" technical>
                <EvidenceValue
                  value={token.evidence.blockHash}
                  label="Block hash"
                  chainId={token.identity.chainId}
                  kind="block"
                />
              </Field>
              <Field label="Transaction hash" technical>
                <EvidenceValue
                  value={token.evidence.transactionHash}
                  label="Transaction hash"
                  chainId={token.identity.chainId}
                  kind="tx"
                />
              </Field>
              <Field label="Log index">{token.evidence.logIndex}</Field>
              <Field label="Emitter">
                <EvidenceValue
                  value={token.evidence.emitterAddress}
                  label="Emitter address"
                  chainId={token.identity.chainId}
                />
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
            </dl>
            <details className="xray-technical-details">
              <summary>Technical verification details</summary>
              <dl>
                <Field label="Finality policy">{token.verification.finalityPolicy}</Field>
                <Field label="Adapter version">{token.verification.adapterVersion}</Field>
                <Field label="ABI version">{token.verification.abiVersion}</Field>
                <Field label="Derivation version">{token.verification.derivationVersion}</Field>
                <Field label="Protocol identifier">{token.source.protocol}</Field>
                <Field label="Generation identifier">{token.source.generation}</Field>
              </dl>
            </details>
          </section>
        </div>
      </div>
    </section>
  );
}

function shortAddress(address: string): string {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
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
