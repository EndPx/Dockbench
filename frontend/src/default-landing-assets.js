const asset = (name) => `/assets/submission/${name}`

export default {
  tencent: asset('tencent.png'),
  screenshots: {
    hero: asset('hero-light.png'),
    heroDark: asset('hero-dark.png'),
    features: asset('vps.png'),
    callToAction: asset('learn.png'),
  },
  badges: [
    ['Tencent Cloud', asset('tencent.png')],
    ['Alibaba Cloud', asset('alibaba.png')],
    ['Cloudeka', asset('cloudeka.png')],
    ['DeepSeek', asset('deepseek.png')],
  ],
  providers: [
    ['OpenAI', asset('openai.png')],
    ['Claude', asset('claude.png')],
    ['GLM', asset('glm.svg')],
    ['Kimi', asset('kimi.png')],
    ['DeepSeek', asset('deepseek.png')],
    ['Netra Runtime', asset('netra.png')],
    ['Alibaba Cloud', asset('alibaba.png')],
    ['Tencent Cloud', asset('tencent.png')],
    ['MaxCloud', asset('maxcloud.png')],
    ['Cloudeka', asset('cloudeka.png')],
  ],
}
