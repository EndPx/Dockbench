import React from 'react'
import { ChevronDown, Search } from 'lucide-react'

export function RowsPerPage({ value, onChange }) {
  return <label className="dbx-page-size">
    <span>Rows</span><span className="dbx-select-frame">
      <select aria-label="Rows per page" value={value} onChange={event => onChange(Number(event.target.value))}>
        {[10, 20, 50].map(size => <option key={size} value={size}>{size}</option>)}
      </select><ChevronDown size={14} aria-hidden="true" />
    </span>
  </label>
}

export function TableSearch({ label, value, onChange }) {
  return <label className="dbx-table-search">
    <span>{label}</span><span><Search size={16} aria-hidden="true" />
      <input type="search" placeholder="Search by model" value={value} maxLength={180} onChange={event => onChange(event.target.value)} />
    </span>
  </label>
}
