import { PigeonShell } from "../components/PigeonShell";

const columns = [
  { label: "Token", group: "identity" },
  { label: "Price", group: "market" },
  { label: "24h", group: "market" },
  { label: "MCap", group: "market" },
  { label: "Volume", group: "market" },
  { label: "Liquidity", group: "market" },
  { label: "Age", group: "provenance", start: true },
  { label: "Deployer", group: "provenance" },
  { label: "Prior Launches", group: "provenance" },
  { label: "Graduation Rate", group: "provenance" },
  { label: "Wallet Concentration", group: "intelligence", start: true },
  { label: "Smart Money", group: "intelligence" },
  { label: "Risk", group: "intelligence" },
  { label: "X-Ray", group: "intelligence" },
];

const rows = Array.from({ length: 6 }, (_, index) => index);

export default function DiscoveryPage() {
  return (
    <PigeonShell activeItem="discovery">
      <section className="discovery-page" aria-labelledby="discovery-title">
        <header className="page-heading">
          <p className="page-kicker">Market intelligence terminal</p>
          <div className="page-heading-row">
            <div>
              <h1 id="discovery-title">Discovery</h1>
              <p>
                Evidence-first launch discovery for Robinhood Chain. Data layers will appear here.
              </p>
            </div>
            <div className="page-readiness" aria-label="Discovery data status">
              <span className="status-dot status-dot-muted" aria-hidden="true" />
              Foundation view
            </div>
          </div>
        </header>

        <section className="discovery-kpis" aria-label="Discovery data availability">
          <article className="discovery-kpi">
            <p>Launches today</p>
            <strong>—</strong>
            <span>Data pending</span>
          </article>
          <article className="discovery-kpi">
            <p>Verified</p>
            <strong>—</strong>
            <span>Data pending</span>
          </article>
          <article className="discovery-kpi">
            <p>High risk</p>
            <strong>—</strong>
            <span>Not assessed</span>
          </article>
          <article className="discovery-kpi">
            <p>Average liquidity</p>
            <strong>—</strong>
            <span>Data pending</span>
          </article>
        </section>

        <section className="discovery-controls" aria-label="Discovery view controls">
          <div className="discovery-tabs" aria-label="Discovery categories">
            <span className="discovery-tab discovery-tab-active">New</span>
            <span className="discovery-tab">Trending</span>
            <span className="discovery-tab">Graduated</span>
            <span className="discovery-tab">Smart Money</span>
          </div>
          <div className="filter-summary" aria-label="Filters are not yet available">
            <span className="filter-glyph" aria-hidden="true" />
            Filters
            <span className="filter-unavailable">Unavailable</span>
          </div>
        </section>

        <section className="discovery-table-card" aria-labelledby="discovery-table-title">
          <div className="table-intro">
            <div>
              <p className="section-label">Directory foundation</p>
              <h2 id="discovery-table-title">Verified launch records</h2>
            </div>
            <p>
              Market, intelligence, and risk fields remain unavailable until their reviewed data
              layers exist.
            </p>
          </div>

          <div className="discovery-table-scroll">
            <table className="discovery-table">
              <caption className="sr-only">
                Visual-only Discovery table foundation. It does not contain token market or
                intelligence data.
              </caption>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th
                      key={column.label}
                      scope="col"
                      data-group={column.group}
                      data-group-start={column.start || undefined}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row} className="discovery-placeholder-row">
                    <td>
                      <span className="placeholder-token">
                        <span className="placeholder-token-mark" aria-hidden="true" />
                        <span>Verified data pending</span>
                      </span>
                    </td>
                    {columns.slice(1).map((column, columnIndex) => (
                      <td
                        key={column.label}
                        aria-label="Data layer coming next"
                        data-group={column.group}
                        data-group-start={column.start || undefined}
                      >
                        <span
                          className={`table-skeleton table-skeleton-${(row + columnIndex) % 3}`}
                          aria-hidden="true"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </section>
    </PigeonShell>
  );
}
