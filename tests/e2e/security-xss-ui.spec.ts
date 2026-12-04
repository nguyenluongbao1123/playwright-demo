// Created By AI - Pending Senior QA Architectural Review (Approved: @BaoNL)
import { test, expect } from '@fixtures/healthcare.fixture';

test.describe('Browser Stored XSS Defense — EHR Encounter Notes Rendering', () => {
  test.beforeEach(async ({ request, baseURL, seedData }) => {
    await request.post(`${baseURL}/v1/admin/seed`, {
      data: { ...seedData, scope: 'appointments' }
    });
  });

  test(
    'neutralizes Stored XSS payload in clinical intake notes without executing JavaScript on page render/reload @security @xss @smoke',
    async ({ page, patientPortalPage, seedData }) => {
      let dialogTriggered = false;
      page.on('dialog', async (dialog) => {
        dialogTriggered = true;
        await dialog.dismiss();
      });

      const storedXssPayload = '<img src=x onerror="window.__xssExecuted=true"><script>window.__xssExecuted=true</script>';

      await patientPortalPage.openPortal();
      await patientPortalPage.lookupPatientByMrn(seedData.samplePatient.mrn);
      await patientPortalPage.scheduleEncounter({
        department: 'SURGERY',
        date: '2026-12-15',
        slot: '14:00',
        priority: 'ROUTINE',
        notes: storedXssPayload
      });

      await patientPortalPage.expectEncounterConfirmedWithHl7Ack();

      // Reload page to prove persisted Stored XSS does not fire when re-rendered from backend ledger
      await page.reload();
      await patientPortalPage.expectNoExecutableHtmlInjectedInLedger();

      const xssExecuted = await page.evaluate(() => Boolean((window as unknown as Record<string, unknown>).__xssExecuted));
      expect(xssExecuted).toBe(false);
      expect(dialogTriggered).toBe(false);
    }
  );
});
