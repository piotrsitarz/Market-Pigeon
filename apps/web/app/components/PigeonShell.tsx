import Link from "next/link";
import type { ReactNode } from "react";

type PigeonShellProps = {
  children: ReactNode;
  activeItem?: "discovery" | "xray";
};

const navigationItems = [
  { id: "discovery", label: "Discovery", href: "/discovery" },
  { id: "xray", label: "X-Ray" },
  { id: "deployers", label: "Deployers" },
  { id: "protocols", label: "Protocols" },
  { id: "watchlist", label: "Watchlist" },
  { id: "alerts", label: "Alerts" },
  { id: "settings", label: "Settings" },
];

function ProductNavigation({ activeItem }: Pick<PigeonShellProps, "activeItem">) {
  return (
    <nav className="product-nav" aria-label="Product navigation">
      <ul>
        {navigationItems.map((item) => (
          <li key={item.label}>
            {item.href ? (
              <Link
                className="product-nav-link"
                href={item.href}
                aria-current={activeItem === item.id ? "page" : undefined}
              >
                <span
                  className={`product-nav-icon product-nav-icon-${item.id}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </Link>
            ) : (
              <span
                className="product-nav-link product-nav-link-static"
                aria-current={activeItem === item.id ? "page" : undefined}
              >
                <span
                  className={`product-nav-icon product-nav-icon-${item.id}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
                <span className="sr-only">Planned product area</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PigeonShell({ children, activeItem }: PigeonShellProps) {
  return (
    <div className="pigeon-app-shell">
      <aside className="pigeon-sidebar">
        <Link className="pigeon-wordmark" href="/discovery" aria-label="Market Pigeon Discovery">
          <span className="pigeon-brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>
            Market <strong>Pigeon</strong>
          </span>
        </Link>

        <div className="sidebar-system-label" aria-label="Pigeon OS version 0.1">
          <span>Pigeon OS</span>
          <span>v0.1</span>
        </div>

        <ProductNavigation activeItem={activeItem} />

        <div className="sidebar-brand-panel" aria-label="Market Pigeon product principle">
          <div className="brand-panel-radar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div>
            <p>Evidence first</p>
            <span>Observe / verify / contextualize</span>
          </div>
          <small>System mode: read-only</small>
        </div>
      </aside>

      <div className="pigeon-workspace">
        <header className="pigeon-topbar">
          <div className="topbar-search" role="search">
            <span className="search-glyph" aria-hidden="true" />
            <input
              aria-label="Search token, wallet, or deployer"
              placeholder="Search token / wallet / deployer"
              readOnly
            />
            <kbd aria-hidden="true">/</kbd>
          </div>

          <div className="topbar-context">
            <span className="live-dot" aria-hidden="true" />
            <span>Robinhood Chain</span>
          </div>

          <div className="topbar-profile" aria-label="Product status: read-only">
            <span className="topbar-status">
              <span className="status-dot status-dot-muted" aria-hidden="true" />
              Read-only
            </span>
            <span className="profile-orb" aria-hidden="true" />
          </div>
        </header>

        <main className="pigeon-main">{children}</main>
      </div>
    </div>
  );
}
