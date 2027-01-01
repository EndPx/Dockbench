import React from 'react'
import qwenLogo from './model-logos/qwen.webp'

const brandRoot = '/assets/dockbench/brands/'
const marks = {
  docker: ['docker.svg', 'docker-dark.svg'],
  github: ['github.svg', 'github-dark.svg'],
  mpp: ['mpp.svg', 'mpp-dark.svg'],
  oci: ['oci.svg', 'oci-dark.svg'],
  openai: ['openai.svg', 'openai-dark.svg'],
  quay: ['quay.png'],
  stellar: ['stellar.png', 'stellar-dark.png'],
  'workers-ai': ['workers-ai.svg'],
}

export function LandingMark({ mark, theme }) {
  if (typeof mark !== 'string') {
    const Icon = mark
    return <Icon size={22} aria-hidden="true" />
  }
  const [lightFile, darkFile] = marks[mark] ?? []
  const light = mark === 'qwen' ? qwenLogo : brandRoot + lightFile
  const dark = darkFile && brandRoot + darkFile

  return <picture className="landing-mark" data-brand={mark} aria-hidden="true">
    {dark && theme === 'system' && <source media="(prefers-color-scheme: dark)" srcSet={dark} />}
    <img src={theme === 'dark' && dark ? dark : light} alt="" width={24} height={24} />
  </picture>
}
