import { expect, test, type Page } from '@playwright/test';
import { at } from '../../src/shared/values.ts';

async function startSession(page: Page, title: string): Promise<void> {
  await page.locator('#desktop-settings').click();
  await page.locator('#settings-session').click();
  await page.locator('#new-session-button').click();
  await page.locator('#new-session-name').fill(title);
  await page.locator('#confirm-new-session').click();
  await expect(page.locator('#session-form')).toHaveCount(0);
  await expect(page.locator('#session-title')).toHaveText(title);
}

test('历史卡片填补短列、随窗口重排，打开详情后焦点回到原卡', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#workspace')).toBeVisible();
  await startSession(page, '周五小聚');
  await page.locator('#add-members-button').click();
  await page.locator('#draft-name-0').fill('测试酒友');
  await page.locator('#add-members-submit').click();
  await expect(page.locator('#add-members-form')).toHaveCount(0);
  for (const name of ['周六小聚', '朋友来坐坐', '一起庆祝遇见彼此'.repeat(3), '还在进行']) await startSession(page, name);
  await page.locator('#nav-history').click();
  const cards = page.locator('#history-list > button');
  await expect(cards).toHaveCount(4);
  const measure = () => cards.evaluateAll(elements => elements.map(element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  }));
  await expect.poll(async () => {
    const rects = await measure();
    return new Set(rects.map(rect => rect.x)).size;
  }).toBe(3);
  const rects = await measure();
  const tall = at(rects, 0);
  const short = at(rects, 1);
  const packed = at(rects, 3);
  expect(tall.height).toBeGreaterThan(short.height);
  expect(packed.x).toBe(short.x);
  expect(packed.y).toBeGreaterThanOrEqual(short.y + short.height);
  expect(packed.y).toBeLessThan(tall.y + tall.height + 12);
  await cards.first().focus();
  await page.keyboard.press('Tab');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#history-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cards.nth(1)).toBeFocused();
  for (const width of [768, 319, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(async () => new Set((await measure()).map(rect => rect.x)).size).toBe(width === 319 ? 1 : width === 768 ? 2 : 3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  expect(errors).toEqual([]);
});

test('工具进出保留焦点，减弱动态效果时关闭页面切换动画', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#workspace')).toBeVisible();
  await page.locator('#mobile-tools').click();
  const menu = page.locator('#tools-list');
  await expect(menu).toHaveCSS('animation-name', 'view-enter');
  await page.locator('#tool-dice').click();
  await expect(page.locator('#dice-title')).toBeFocused();
  await page.locator('#tools-back').click();
  await expect(page.locator('#tool-dice')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(menu).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Tab');
  await expect(page.locator('#tool-charades')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#charades-title')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#charades-title')).toBeFocused();
});
