import { expect, test } from '@playwright/test'

test('dictated Arabic question is transcribed and answered', async ({ page }) => {
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ''
      interimResults = false
      continuous = false
      onresult: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      start() {
        ;(window as unknown as { __recLang: string }).__recLang = this.lang
        const phrase = 'كم عدد العملاء المتأثرين؟'
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: phrase.slice(0, 6) }], { isFinal: false })] }), 100)
        setTimeout(() => {
          this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: phrase }], { isFinal: true })] })
          this.onend?.()
        }, 400)
      }
      stop() {
        this.onend?.()
      }
      abort() {}
    }
    const w = window as unknown as Record<string, unknown>
    w.webkitSpeechRecognition = FakeRecognition
    w.SpeechRecognition = FakeRecognition
  })
  await page.goto('/#/overview?pace=0.25&lang=ar')
  await page.getByTestId('expert-mic').click()
  await expect(page.getByTestId('user-turn').last()).toHaveText('كم عدد العملاء المتأثرين؟')
  expect(await page.evaluate(() => (window as unknown as { __recLang: string }).__recLang)).toBe('ar-SA')
  const answer = page.getByTestId('expert-answer').last()
  await expect(answer).toHaveAttribute('data-intent', 'customers')
  await expect(answer.getByTestId('speak-answer')).toBeVisible()
})

test('microphone is hidden when speech recognition is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.webkitSpeechRecognition
    delete w.SpeechRecognition
  })
  await page.goto('/#/overview?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-input')).toBeVisible()
  await expect(page.getByTestId('expert-mic')).toHaveCount(0)
})
