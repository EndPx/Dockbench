
export const appTemplates = [
  {
    id: 'n8n', name: 'n8n', mode: 'Self-host',
    description: 'Build and run automations with the official n8n image.',
    compose: 'n8n.compose.yaml', port: 5678,
    docs: 'https://docs.n8n.io/hosting/installation/docker/',
  },
  {
    id: 'n8n-ffmpeg', name: 'n8n (ffmpeg included)', mode: 'Self-host',
    description: 'Run n8n with FFmpeg and ffprobe available in the container.',
    compose: 'n8n-ffmpeg.compose.yaml', port: 5679,
    docs: 'https://docs.n8n.io/hosting/installation/docker/',
  },
  {
    id: 'hermes', name: 'Hermes', mode: 'Self-host',
    description: 'Set up the Nous Research agent using its official container.',
    compose: 'hermes.compose.yaml',
    setup: 'docker compose -f hermes.compose.yaml run --rm hermes setup',
    access: 'Interactive terminal',
    docs: 'https://hermesagent.com/docs/user-guide/docker#quick-start',
  },
  {
    id: 'qwenpaw', name: 'QwenPaw', mode: 'Self-host',
    description: 'Run the official AgentScope workspace and configure your model provider in the console.',
    compose: 'qwenpaw.compose.yaml', port: 8088,
    docs: 'https://github.com/agentscope-ai/QwenPaw/blob/v2.3.1/website/public/docs/quickstart.en.md#option-3-docker',
  },
  {
    id: 'sumorouter', name: 'SumoRouter', mode: 'Vendor setup',
    description: 'Run a SumoRouter instance with its own AI gateway and billing.',
    docs: 'https://docs.sumorouter.com/admin/self-hosting',
  },
]
