import { expect, test, type Page } from '@playwright/test';

const DEFAULT_USERNAME = 'admin';
const DEFAULT_PASSWORD = 'supertools@2810';

async function signIn(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Username').fill(DEFAULT_USERNAME);
  await page.getByLabel('Password').fill(DEFAULT_PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test('requires sign-in and rejects an invalid password', async ({ page }) => {
  await page.goto('/tools/bookmarks');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();

  await page.getByLabel('Username').fill(DEFAULT_USERNAME);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('Invalid username or password.')).toBeVisible();

  await page.getByLabel('Password').fill(DEFAULT_PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveTitle('Dashboard · SuperTools');

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('creates a note with autosave and preview', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(page).toHaveURL(/\/tools\/notes$/);
  await expect(page.getByRole('heading', { name: 'Notes' })).toBeVisible();

  await page
    .locator('header')
    .getByRole('button', { name: 'New Note' })
    .click();
  await page.getByLabel('Note Title').fill('Smoke test note');
  await page.getByLabel('Note Content').fill('## Smoke heading\n\nBody text for the preview.');
  await expect(page.getByText(/Saved/)).toBeVisible();

  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(
    page.getByRole('heading', { name: 'Smoke heading' }),
  ).toBeVisible();
  await expect(page.getByText('Body text for the preview.')).toBeVisible();

  await page
    .locator('header')
    .getByRole('button', { name: 'Export' })
    .click();
  const exportDialog = page.getByRole('dialog');
  await expect(
    exportDialog.getByRole('heading', { name: 'Export Note' }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await exportDialog.getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('notes-Smoke test note.md');
  await expect(exportDialog).not.toBeVisible();

  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
  await page
    .locator('header')
    .getByRole('button', { name: 'New Task' })
    .click();
  await page.getByLabel('Task Title').fill('Smoke test task');
  await page.getByRole('button', { name: 'Create Task' }).click();
  await expect(page.getByText('Smoke test task').first()).toBeVisible();
});

test('creates a project, task, milestone, and Gantt chart', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page).toHaveURL(/\/tools\/projects$/);
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

  await page.getByRole('button', { name: 'Add Project' }).click();
  const projectDialog = page.getByRole('dialog');
  await projectDialog.locator('#project-title').fill('Smoke Project');
  await projectDialog.locator('#project-start-date').fill('2027-05-01');
  await projectDialog.locator('#project-due-date').fill('2027-06-30');
  await projectDialog.locator('#project-description').fill('Smoke project description');
  await projectDialog.locator('#project-stakeholders').fill('Alice Example');
  await projectDialog.locator('#project-stakeholders').press('Enter');
  await projectDialog.locator('#project-stakeholders').fill('Bob Example');
  await projectDialog.locator('#project-stakeholders').press('Enter');
  await projectDialog.getByRole('button', { name: 'Create Project' }).click();
  await expect(projectDialog).not.toBeVisible();

  const projectLink = page.getByRole('link', { name: 'Smoke Project', exact: true });
  await expect(projectLink).toBeVisible();
  await projectLink.click();
  await expect(page).toHaveURL(/\/tools\/projects\//);
  await expect(page.getByRole('heading', { name: 'Smoke Project' })).toBeVisible();
  await expect(page.getByText('01/05/2027')).toBeVisible();
  await expect(page.getByText('Smoke project description')).toBeVisible();
  await expect(page.getByText('Alice Example')).toBeVisible();
  await expect(page.getByText('Bob Example')).toBeVisible();

  await page.getByRole('button', { name: 'Add Task' }).first().click();
  const taskDialog = page.getByRole('dialog');
  await taskDialog.locator('#project-task-title').fill('Smoke Task');
  await taskDialog.locator('#project-task-category').fill('Phase 1');
  await taskDialog.locator('#project-task-start').fill('2027-06-01');
  await taskDialog.locator('#project-task-due').fill('2027-06-02');
  await taskDialog
    .getByLabel('Task progress percentage')
    .fill('50');
  await taskDialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(taskDialog).not.toBeVisible();
  await expect(page.getByText('Smoke Task')).toBeVisible();
  await expect(page.getByText('Phase 1')).toBeVisible();
  await expect(page.getByText('In-Progress')).toBeVisible();
  await expect(page.getByText('50%').first()).toBeVisible();

  await page.getByRole('button', { name: 'Add Task' }).first().click();
  const secondTaskDialog = page.getByRole('dialog');
  await secondTaskDialog.locator('#project-task-title').fill('Smoke Task 2');
  await secondTaskDialog.locator('#project-task-category').fill('Phase 2');
  await secondTaskDialog.locator('#project-task-start').fill('2027-06-03');
  await secondTaskDialog.locator('#project-task-due').fill('2027-06-04');
  await secondTaskDialog
    .getByLabel('Task progress percentage')
    .fill('100');
  await secondTaskDialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(secondTaskDialog).not.toBeVisible();
  await expect(page.getByText('75%').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Gantt chart' }).click();
  await expect(page.locator('[data-slot="gantt-bar"]').first()).toBeVisible();
  const sourceHandle = page.getByLabel('Create dependency from Smoke Task', {
    exact: true,
  });
  const targetBar = page
    .locator('[data-slot="gantt-bar"]')
    .filter({ has: page.getByLabel('Create dependency from Smoke Task 2', { exact: true }) });
  await targetBar.scrollIntoViewIfNeeded();
  const sourceBox = await sourceHandle.boundingBox();
  const targetBox = await targetBar.boundingBox();
  expect(sourceBox).toBeTruthy();
  expect(targetBox).toBeTruthy();
  if (sourceBox && targetBox) {
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.locator('[data-slot="gantt-dependency-hit"]')).toHaveCount(1);
  await page
    .locator('[data-slot="gantt-dependency-hit"]')
    .first()
    .dispatchEvent('click');
  await page.getByRole('button', { name: 'Remove dependency' }).click();
  await expect(page.locator('[data-slot="gantt-dependency-hit"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add Milestone' }).click();
  const milestoneDialog = page.getByRole('dialog');
  await milestoneDialog.locator('#project-milestone-title').fill('Approval');
  await milestoneDialog.locator('#project-milestone-date').fill('2027-06-15');
  await milestoneDialog.getByRole('button', { name: 'Add Milestone' }).click();
  await expect(milestoneDialog).not.toBeVisible();
  await expect(page.getByText('Approval').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Kanban board' }).click();
  await expect(page.getByText('Open', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('On-Going', { exact: true })).toBeVisible();
  await expect(page.getByText('On-Hold', { exact: true })).toBeVisible();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
  await expect(page.getByText('Completed').first()).toBeVisible();
  const openColumn = page.locator('[data-kanban-column="open"]');
  const completedColumn = page.locator('[data-kanban-column="completed"]');
  await expect(openColumn.getByText('Smoke Task', { exact: true })).toBeVisible();
  const moveHandle = page.getByLabel('Move Smoke Task', { exact: true });
  const moveBox = await moveHandle.boundingBox();
  const completedBox = await completedColumn.boundingBox();
  if (moveBox && completedBox) {
    await page.mouse.move(moveBox.x + moveBox.width / 2, moveBox.y + moveBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(completedBox.x + completedBox.width / 2, completedBox.y + completedBox.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await expect(completedColumn.getByText('Smoke Task', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Archive Project' }).click();
  await expect(page.getByText('Archived', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Unarchive Project' }).click();
  await expect(page.getByRole('button', { name: 'Archive Project' })).toBeVisible();

  await page.getByRole('link', { name: 'Back to Projects' }).click();
  await expect(page).toHaveURL(/\/tools\/projects$/);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^projects-.*\.xlsx$/);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open Projects' })).toBeVisible();
  await expect(page.locator('a[title="Open project: Smoke Project"]')).toBeVisible();
});

test('creates and opens a bookmark without external network access', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Bookmarks', exact: true }).click();
  await expect(page).toHaveURL(/\/tools\/bookmarks$/);
  await expect(page.getByRole('heading', { name: 'Bookmarks' })).toBeVisible();

  const origin = new URL(page.url()).origin;
  await page
    .locator('header')
    .getByRole('button', { name: 'Add Bookmark' })
    .click();
  await page
    .getByPlaceholder('Enter a bookmark title')
    .fill('Local smoke bookmark');
  await page.getByPlaceholder('https://example.com/page').fill(`${origin}/`);
  await page.getByRole('button', { name: 'Create Bookmark' }).click();

  const row = page.getByRole('link', { name: /Local smoke bookmark/ });
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute('href', `${origin}/`);
  await expect(row).toHaveAttribute('target', '_blank');

  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () =>
        Promise.reject(
          new DOMException('Clipboard blocked for test', 'NotAllowedError'),
        ),
    });
  });
  await page
    .getByRole('button', { name: 'Copy URL for Local smoke bookmark' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Copied URL for Local smoke bookmark' }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(`${origin}/`);
});

test('supports command menu, settings tabs, theme toggle, and mobile layout', async ({
  page,
}) => {
  await signIn(page);

  await page.getByRole('button', { name: 'Open command menu' }).click();
  await page
    .getByPlaceholder('Search pages, apps, actions, employees...')
    .fill('Bookmarks');
  await page.getByRole('option', { name: /Bookmarks/ }).first().click();
  await expect(page).toHaveURL(/\/tools\/bookmarks$/);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);

  await page.getByRole('tab', { name: 'AI', exact: true }).click();
  await expect(
    page.locator('label[for="ai-embedding-model"]'),
  ).toHaveText('Embedding Model');
  await expect(page.locator('label[for="ai-model"]')).toHaveText('AI Model');
  await expect(page.locator('label[for="deepseek-model"]')).toHaveText(
    'Chat Model',
  );
  await expect(page.getByText('OpenRouter', { exact: true })).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Provider', exact: true })
    .click();
  await page.getByRole('option', { name: 'OpenRouter' }).click();
  await expect(page.getByText('Using the OpenRouter Card')).toBeVisible();
  await expect(page.locator('#chat-openai-model')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Shortcuts' }).click();
  await expect(page.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.getByRole('button', { name: 'Switch to Dark Mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Switch to Light Mode' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);

  await page.goto('/tools/ems');
  await expect(
    page.getByRole('tab', { name: /^Active \(\d+\)$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('tab', { name: /^Archived \(\d+\)$/ }),
  ).toBeVisible();
  await page.goto('/tools/todos');
  await expect(
    page.getByRole('tab', { name: /^Tasks \(\d+\)$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('tab', { name: /^Logbook \(\d+\)$/ }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(hasHorizontalOverflow).toBe(false);
});
