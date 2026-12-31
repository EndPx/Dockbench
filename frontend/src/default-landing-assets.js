function screenshot(page, alt) {
  return {
    light: `/assets/dockbench/${page}-light.png`,
    dark: `/assets/dockbench/${page}-dark.png`,
    alt,
  }
}

export default {
  screenshots: {
    hero: screenshot('workspace', 'Dockbench dashboard with the Stellar wallet, AI usage, and Container Hosting'),
    features: screenshot('hosting', 'Dockbench Apps page with the public image form and a confirmed Testnet settlement'),
    callToAction: screenshot('models', 'Dockbench AI model catalog with model IDs and token prices'),
  },
}
