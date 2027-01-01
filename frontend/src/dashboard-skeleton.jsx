import React from 'react'
import './dashboard-skeleton.css'

export function Skeleton({ shape = 'line' }) {
  return <span className="workspace-skeleton-shape" data-shape={shape} aria-hidden="true" />
}

export function LoadingRows({ label, rows = 3 }) {
  return <div className="workspace-loading-rows" role="status">
    <span className="workspace-loading-label">{label}</span>
    {Array.from({ length: rows }, (_, index) => <div className="workspace-loading-row" key={index} aria-hidden="true">
      <Skeleton />
      <Skeleton shape="short" />
    </div>)}
  </div>
}

export function HostingSkeleton() {
  return <section className="stellar-chat panel stellar-hosting-panel hosting-panel-skeleton" role="status">
    <span className="workspace-loading-label">Loading Container Hosting…</span>
    <div className="hosting-summary" aria-hidden="true">
      <div className="stellar-chat-header hosting-skeleton-header">
        <div><Skeleton shape="deployment-icon" /><Skeleton shape="hosting-title" /></div>
        <Skeleton shape="pill" />
      </div>
      <div className="hosting-summary-terms">
        {[0, 1, 2].map(index => <div key={index}>
          <Skeleton shape="hosting-label" />
          <Skeleton shape="hosting-value" />
        </div>)}
      </div>
    </div>
    <div className="hosting-skeleton-status" aria-hidden="true"><Skeleton shape="hosting-title" /></div>
    <div className="hosting-skeleton-form" aria-hidden="true">
      <Skeleton shape="hosting-label" />
      <Skeleton shape="hosting-input" />
      <Skeleton shape="hosting-hint" />
    </div>
    <div className="stellar-chat-actions" aria-hidden="true">
      <Skeleton shape="hosting-button" />
      <Skeleton shape="hosting-button" />
    </div>
  </section>
}

export function DashboardSkeleton({ page }) {
  return <div className="workspace-page-skeleton" role="status">
    <span className="workspace-loading-label">Loading dashboard…</span>
    <div className="workspace-loading-heading" aria-hidden="true">
      <Skeleton shape="title" />
      <Skeleton shape="subtitle" />
    </div>
    {page === 'Overview' ? <div className="dbx-overview" aria-hidden="true">
      <div className="dbx-report-card workspace-loading-card">
        <Skeleton shape="short" />
        <Skeleton shape="well" />
        <Skeleton shape="pill" />
      </div>
      <div className="dbx-report-card workspace-loading-card">
        <Skeleton shape="short" />
        <Skeleton />
        <Skeleton shape="subtitle" />
      </div>
      <div className="dbx-report-card dbx-overview-hosting workspace-loading-card">
        <Skeleton shape="short" />
        <Skeleton shape="subtitle" />
      </div>
    </div> : <div className="panel workspace-loading-card" aria-hidden="true">
      <Skeleton shape="short" />
      <Skeleton />
      <Skeleton />
      <Skeleton shape="subtitle" />
    </div>}
  </div>
}
