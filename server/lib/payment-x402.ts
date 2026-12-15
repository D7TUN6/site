import type { Request, Response, NextFunction } from 'express'

export function createPaymentMiddleware() {
  const walletAddress = process.env.WALLET_ADDRESS
  if (!walletAddress) {
    console.warn('x402: WALLET_ADDRESS not set — payment middleware disabled')
    return null
  }

  const protectedRoute = '/api/releases/prepare'

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path !== protectedRoute || req.method !== 'POST') return next()
    if (req.user) return next()
    if (req.headers['x-payment'] || req.headers['payment-signature']) {
      return next()
    }

    res.status(402).json({
      error: 'payment_required',
      message: 'Stablecoin payment required to prepare audio download',
      payment: {
        scheme: 'exact',
        network: 'eip155:8453',
        payTo: walletAddress,
        price: '0.01',
        currency: 'USD',
        facilitatorUrl: process.env.FACILITATOR_URL || 'https://api.facilitator.x402.org/v1',
      },
      policyUrl: '/.well-known/x402',
    })
  }
}
