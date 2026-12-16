import fs from 'node:fs'
import wwebjs from 'whatsapp-web.js'

const { Client, LocalAuth } = wwebjs

function resolveChromePath(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean) as string[]

  return candidates.find((p) => fs.existsSync(p))
}

export function createWhatsAppClient(): InstanceType<typeof Client> {
  const executablePath = resolveChromePath()

  return new Client({
    authStrategy: new LocalAuth({
      clientId: 'recall-whatsapp',
      dataPath: '.wwebjs_auth',
    }),
    puppeteer: {
      headless: true,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    },
  })
}
