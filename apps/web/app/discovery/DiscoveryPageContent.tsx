import Link from "next/link";
import React, { type ReactNode } from "react";

import type { DiscoveryResult, DiscoveryTokenDto } from "../../lib/discovery/discovery";
import { sourceGenerationLabel, sourceProtocolLabel } from "../../lib/presentation/sourceLabels";

const columns = ["Token", "Source", "Deployer", "Curve", "Quote", "Block", "Verification", "X-Ray"];

function Address({ value }: { value: string }) {
  return (
    <code className="discovery-address" title={value}>
      <span aria-hidden="true">
        {value.slice(0, 8)}…{value.slice(-6)}
      </span>
      <span className="sr-only">{value}</span>
    </code>
  );
}

function TokenRow({ token }: { token: DiscoveryTokenDto }) {
  const { identity, source, launch, evidence } = token;
  return (
    <tr className="discovery-record-row">
      <td>
        <Address value={identity.address} />
        <small className="discovery-cell-detail">Chain {identity.chainId}</small>
      </td>
      <td>
        {sourceProtocolLabel(source.protocol)}
        <small className="discovery-cell-detail">{sourceGenerationLabel(source.generation)}</small>
      </td>
      <td>
        <Address value={launch.deployerAddress} />
      </td>
      <td>
        <Address value={launch.curveAddress} />
      </td>
      <td>
        {launch.quoteAsset.kind === "native" ? (
          "Native asset"
        ) : (
          <>
            <Address value={launch.quoteAsset.address} />
            <small className="discovery-cell-detail">
              ERC-20 · Chain {launch.quoteAsset.chainId}
            </small>
          </>
        )}
      </td>
      <td>
        <code>{evidence.blockNumber}</code>
        <small className="discovery-cell-detail">Log {evidence.logIndex}</small>
      </td>
      <td>
        <span className="discovery-verification">Verified evidence</span>
        <small className="discovery-cell-detail">Canonical at verification</small>
      </td>
      <td>
        <Link
          className="discovery-link"
          href={`/tokens/${identity.chainId}/${encodeURIComponent(identity.address)}`}
          prefetch={false}
          aria-label={`Open X-Ray for ${identity.address} on chain ${identity.chainId}`}
        >
          Open X-Ray
        </Link>
      </td>
    </tr>
  );
}

function PageState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="discovery-state" role="status">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

type DiscoveryPageContentProps = {
  result: DiscoveryResult | { kind: "loading" };
  cursorPresent?: boolean;
};

export function DiscoveryPageContent({ result, cursorPresent = false }: DiscoveryPageContentProps) {
  return (
    <section className="discovery-page" aria-labelledby="discovery-title">
      <header className="page-heading">
        <p className="page-kicker">Persisted chain evidence</p>
        <div className="page-heading-row">
          <div>
            <h1 id="discovery-title">Discovery</h1>
            <p>
              Browse reviewed launch records, then open X-Ray to trace their identity and evidence.
            </p>
          </div>
          <div className="page-readiness">Persisted records</div>
        </div>
      </header>

      <section className="discovery-table-card" aria-labelledby="discovery-table-title">
        <div className="table-intro">
          <div>
            <p className="section-label">Ordered by launch evidence</p>
            <h2 id="discovery-table-title">Verified launches</h2>
          </div>
          <p>
            Coverage is limited to persisted eligible records. Ingestion is manually started; this
            view does not represent complete coverage or current chain state. Canonical at
            verification records past verification, not current canonicality or token safety.
          </p>
        </div>

        {result.kind === "loading" ? (
          <div aria-busy="true">
            <PageState title="Loading persisted records">
              Reading verified launch evidence.
            </PageState>
          </div>
        ) : result.kind === "invalid_input" ? (
          <PageState title="Invalid Discovery cursor">
            This pagination link is invalid.{" "}
            <Link className="discovery-link" href="/discovery" prefetch={false}>
              Return to first page
            </Link>
            .
          </PageState>
        ) : result.kind === "unavailable" ? (
          <PageState title="Discovery unavailable">
            Persisted records could not be read.{" "}
            <Link className="discovery-link" href="/discovery" prefetch={false}>
              Try again from first page
            </Link>
            .
          </PageState>
        ) : (
          <>
            {result.tokens.length === 0 ? (
              <PageState title="No verified records on this page">
                {result.pageInfo.hasNextPage
                  ? "No records on this page passed the reviewed checks. Continue to the next page of persisted evidence."
                  : "No eligible verified persisted launch records were found on this page. This does not imply there are no launches on chain."}
              </PageState>
            ) : (
              <div
                className="discovery-table-scroll"
                role="region"
                aria-label="Verified launch records"
                tabIndex={0}
              >
                <table className="discovery-table">
                  <caption className="sr-only">
                    Verified persisted records ordered by block descending, log descending, then
                    token address ascending.
                  </caption>
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.tokens.map((token) => (
                      <TokenRow
                        key={`${token.identity.chainId}:${token.identity.address}`}
                        token={token}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <nav className="discovery-pagination" aria-label="Discovery pagination">
              <span className="discovery-page-count">
                {result.tokens.length} {result.tokens.length === 1 ? "record" : "records"} shown
              </span>
              {cursorPresent && (
                <Link className="discovery-link" href="/discovery" prefetch={false}>
                  Return to first page
                </Link>
              )}
              {result.pageInfo.hasNextPage && result.pageInfo.nextCursor !== null ? (
                <Link
                  className="discovery-link"
                  href={`/discovery?cursor=${encodeURIComponent(result.pageInfo.nextCursor)}`}
                  prefetch={false}
                >
                  Next page
                </Link>
              ) : (
                <span>End of persisted records</span>
              )}
            </nav>
          </>
        )}
      </section>
    </section>
  );
}
