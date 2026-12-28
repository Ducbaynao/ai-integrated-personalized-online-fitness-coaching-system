// Local preview only. Run from the repository root with Playwright and Chromium installed.
const { chromium } = require('playwright');
const { parseEnv } = require('node:util');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const mode = process.argv[2];
assert(['workout', 'both'].includes(mode), 'Expected workout or both');
const password = parseEnv(readFileSync('scratch/langgraph-v2/.env.local', 'utf8')).STUDENT;
assert(password, 'Missing synthetic preview credential');
const web = 'http://127.0.0.1:18105';
const api = 'http://127.0.0.1:8082';
const prompt = "Tạo cho tôi lịch tập và thực đơn 7 ngày, mục tiêu giảm cân, tập 3 buổi mỗi tuần, 30 phút mỗi buổi, tập tại nhà chỉ dùng trọng lượng cơ thể, không chấn thương và không dị ứng thực phẩm.";

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.V15_CHROMIUM || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
    page.setDefaultTimeout(120000);
    const el = id => page.getByTestId(id);
    // Never send the test credentials or a draft decision to a remote API.
    await page.route('**/*', route => {
      const origin = new URL(route.request().url()).origin;
      return [web, api].includes(origin) ? route.continue() : route.abort();
    });
    const post = async (suffix, action) => {
      const response = page.waitForResponse(r => r.request().method() === 'POST' &&
        r.url().startsWith(api + '/api/v1/ai/') && r.url().endsWith(suffix));
      await action();
      const r = await response;
      assert(r.ok(), suffix + ' HTTP ' + r.status());
      console.log(suffix, r.status());
      return r;
    };
    await page.goto(web + '/sign-in', { waitUntil: 'domcontentloaded' });
    await el('email-input').fill('s-dom1@synthetic.fit.local');
    await el('password-input').fill(password);
    await el('submit-sign-in').click();
    async function apply(templateId) {
        assert.match(templateId, /^[a-f0-9-]{36}$/);
        if (await el('plan-close').isVisible()) await el('plan-close').click();
        await el('student-tab-personalize').click();
        await el('personalization-library').click();
        await el('template-open-' + templateId).click();
        const applied = page.waitForResponse(r => r.request().method() === 'POST' &&
          r.url().endsWith('/planner/templates/' + templateId + '/apply-range'));
        await el('template-detail-apply-' + templateId).click();
        if (mode === 'both') {
          const confirm = el('planner-confirm-apply-btn');
          await confirm.waitFor();
          await page.getByLabel('Đang kiểm tra lịch').waitFor({state:'hidden'});
          if (await el('planner-use-suggestions').isVisible()) await el('planner-use-suggestions').click();
          assert.equal(await page.getByText(/Ngày có lịch sẽ bị thay thế/).count(), 0);
          await confirm.click({timeout: 25000});
        }
        const result = await applied;
        if (!result.ok()) {
          console.log('apply error', (await result.text()).slice(0, 450));
          console.log('fields', Object.keys(result.request().postDataJSON()));
        }
        assert(result.ok(), 'Apply HTTP ' + result.status());
        const json = await result.json();
        const month = json.data ?? json;
        assert.equal(month.activeSelection.templateId, templateId);
        console.log('applied', month.activeSelection.syncStatus, month.activeSelection.appliedStartDate,
          month.activeSelection.appliedEndExclusive);
        assert.equal(month.activeSelection.syncStatus, 'IN_SYNC');
        await el('personalization-tab').waitFor({timeout: 20000});
        await page.waitForTimeout(1500);
        console.log('personal calendar', page.url().split('?')[0]);
    }
    if (process.argv[3] === '--read-day') {
      assert.match(process.argv[4], /^\d{4}-\d{2}-\d{2}$/);
      await el('student-tab-personalize').click();
      const day = el('schedule-day-' + process.argv[4]);
      await day.waitFor({timeout:30000});
      assert.match(await day.getAttribute('aria-label'), /có lịch dự kiến/);
      await day.click();
      const rows = page.locator('[data-testid^="wf-meal-timeline-row-"]');
      await rows.first().waitFor({timeout:10000});
      assert.equal(await rows.count(), 3);
      assert.equal(await rows.getByText(/AI ước tính khoảng/).count(), 3);
      const exercises = await page.locator('[data-testid^="planner-exercise-"]').count();
      if (process.argv.includes('--training')) assert(exercises > 0);
      console.log('Three meals with estimates after new login, exercises', exercises);
      return;
    }
    await el('student-tab-chatbot').click();
    await el('chatbot-draft').waitFor();
    await page.getByLabel('Cuộc trò chuyện mới', { exact: true }).click();
    if (await el('chatbot-confirm').isVisible()) await el('chatbot-confirm').click();
    const send = () => el('chatbot-send').click();
    await el('chatbot-draft').fill(mode === 'both' ? prompt : 'Tạo lịch tập 7 ngày');
    const turn = await post('/turns', send);
    console.log('conversation', new URL(turn.url()).pathname.split('/').at(-2));
    await el('chatbot-send').waitFor();
    if (mode === 'workout') {
      for (const id of ['days-3', 'min-30', 'eq-bw', 'lim-none']) {
        await el('inline-chip-' + id).click();
        await el('reply-remove-' + id).waitFor();
        await post('/clarify', send);
        await el('reply-remove-' + id).waitFor({ state: 'hidden' });
        console.log('confirmed', id);
      }
    }
    const card = page.locator('[data-testid^="open-workflow-draft-"]');
    await card.waitFor({timeout: 15000});
    const label = await card.getAttribute('aria-label');
    console.log('preview', label);
    assert.match(label, /3 buổi/);
    await card.click();
    await el('plan-detail').waitFor();
    assert.equal(await page.locator('[data-testid^="plan-date-"]').count(), 7);
    if (await el('review-before-save').isVisible()) {
      await el('review-before-save').click();
      throw new Error('Reference review required. No decision sent.');
    }
    if (mode === 'both') {
      assert.match(label, /21 bữa/);
      for (const date of await page.locator('[data-testid^="plan-date-"]').all()) {
        await date.click();
        await el('plan-estimated-kcal').waitFor({timeout: 8000});
        assert.equal(await el('plan-timeline').getByText(/AI ước tính khoảng/).count(), 3);
        const text = await el('plan-estimated-kcal').innerText();
        const kcal = Number(text.match(/(\d+) kcal/)?.[1]);
        assert(kcal >= 1000, 'Check low or incomplete full-day estimate before saving');
        console.log(await date.getAttribute('data-testid'), kcal);
      }
    }
    const save = page.locator('[data-testid^="inline-save-draft-"]');
    await save.waitFor();
    assert(await save.isEnabled(), 'Draft cannot be accepted');
    console.log('draft', await save.getAttribute('data-testid'));
    if (process.argv.includes('--accept')) {
      const decision = page.waitForResponse(r => r.request().method() === 'POST' &&
        r.url().startsWith(api + '/api/v1/ai/workflows/drafts/'));
      await save.click();
      const accepted = await decision;
      assert(accepted.ok(), 'Decision failed ' + accepted.status());
      const body = await accepted.json();
      const templateId = (body.data ?? body).domainResult?.templateId;
      await page.locator('[data-testid^="inline-workflow-saved-"]').waitFor({state:'attached'});
      console.log('accepted', templateId);
      if (process.argv.includes('--apply')) {
        await apply(templateId);
      }
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error.message.replaceAll(password, '***').slice(0, 250));
  process.exitCode = 1;
});
