import { Asset, Networks } from '@stellar/stellar-sdk'

const circleIssuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
const demoIssuer = 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI'

export const paymentAssets = {
  USDC: { code: 'USDC', issuer: circleIssuer, sac: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', decimals: 7 },
  MOCKUSDC: { code: 'MOCKUSDC', issuer: demoIssuer, sac: 'CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ', decimals: 7 },
}

export function classicAsset(profile) {
  const asset = new Asset(profile.code, profile.issuer)
  if (asset.contractId(Networks.TESTNET) !== profile.sac) throw new Error('Unexpected Testnet SAC')
  return asset
}
