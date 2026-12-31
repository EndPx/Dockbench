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
