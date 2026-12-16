import QRCode from 'qrcode'

export interface QrState {
  qrRaw: string | null
  qrDataUrl: string | null
  generatedAt: string | null
}

export async function generateQrPayload(qrText: string): Promise<QrState> {
  const qrDataUrl = await QRCode.toDataURL(qrText, {
    width: 280,
    margin: 2,
  })
  return {
    qrRaw: qrText,
    qrDataUrl,
    generatedAt: new Date().toISOString(),
  }
}
