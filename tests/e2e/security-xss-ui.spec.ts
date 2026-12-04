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

      const storedXssPayload =
        '<script>window.__xssExecuted=true</script><img src=x onerror="window.__xssExecuted=true">"><svg/onload="window.__xssExecuted=true">';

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

  test(
    'prevents client-side JavaScript (document.cookie) from stealing HttpOnly clinician session cookie @security @xss @smoke',
    async ({ page, patientPortalPage, seedData }) => {
      await patientPortalPage.openPortal();
      await patientPortalPage.expectClinicianAuthenticated(seedData.clinician.staffId);

      // Even if a script ran in the page, document.cookie MUST NOT expose the HttpOnly session token
      const readableJsCookies = await page.evaluate(() => document.cookie);
      expect(readableJsCookies).not.toContain('clinician_staff');

      // Browser cookie jar confirms the real session cookie is flagged HttpOnly + SameSite=Lax
      const jarCookies = await page.context().cookies();
      const sessionCookie = jarCookies.find((c) => c.name === 'clinician_staff');
      expect(sessionCookie).toBeDefined();
      expect(sessionCookie?.httpOnly).toBe(true);
      expect(sessionCookie?.sameSite).toBe('Lax');
    }
  );
});
