// Created By AI - Pending Senior QA Architectural Review (Approved: @BaoNL)
import { test, expect } from '@playwright/test';

const TOKENS = {
  facANurse: 'Bearer demo-facA-nurse-token',
  facAAdmin: 'Bearer demo-facA-admin-token',
  facBAdmin: 'Bearer demo-facB-admin-token',
  forged: 'Bearer demo-tampered-invalid-token'
};

test.describe('OWASP API1/API5 Security — Multi-Tenant IDOR (Horizontal) & RBAC (Vertical) Controls', () => {
  test.beforeEach(async ({ request }) => {
    await request.post('admin/seed', { data: { scope: 'security' } });
  });

  test(
    'blocks unauthenticated and forged-token access to tenant patient records with HTTP 401 @security @idor @smoke',
    async ({ request }) => {
      const noAuthRes = await request.get('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: '' }
      });
      expect(noAuthRes.status()).toBe(401);
      const noAuthBody = await noAuthRes.json();
      expect(noAuthBody.errorCode).toBe('AUTH_TOKEN_REQUIRED');
      expect(JSON.stringify(noAuthBody)).not.toContain('Nguyen Van An');

      const forgedRes = await request.get('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: TOKENS.forged }
      });
      expect(forgedRes.status()).toBe(401);
      const forgedBody = await forgedRes.json();
      expect(forgedBody.errorCode).toBe('AUTH_TOKEN_INVALID');
    }
  );

  test(
    'blocks Horizontal Privilege Escalation (Cross-Tenant IDOR): Facility A Admin cannot read Facility B record @security @idor @smoke',
    async ({ request }) => {
      const response = await request.get('tenants/FAC-B-HCM/records/REC-B-205', {
        headers: { Authorization: TOKENS.facAAdmin }
      });

      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
      // Verify zero PII/PHI data leakage from Tenant B
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain('Pham Minh Tuan');
      expect(serialized).not.toContain('0908-000-205');
    }
  );

  test(
    'blocks Nested Object-Level IDOR (BOLA): Facility A Admin supplying own tenant path with Facility B recordId @security @idor',
    async ({ request }) => {
      const response = await request.get('tenants/FAC-A-DN/records/REC-B-205', {
        headers: { Authorization: TOKENS.facAAdmin }
      });

      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
      expect(JSON.stringify(body)).not.toContain('Pham Minh Tuan');
    }
  );

  test(
    'blocks Vertical Privilege Escalation (BFLA): Nurse cannot access Admin-only facility revenue report @security @idor @smoke',
    async ({ request }) => {
      const response = await request.get('tenants/FAC-A-DN/reports/revenue', {
        headers: { Authorization: TOKENS.facANurse }
      });

      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body).toMatchObject({
        errorCode: 'RBAC_INSUFFICIENT_ROLE',
        requiredRole: 'ADMIN',
        actualRole: 'NURSE'
      });
      expect(body).not.toHaveProperty('grossRevenueUsd');
    }
  );

  test(
    'blocks Vertical Privilege Escalation on destructive DELETE: Nurse cannot delete patient record and data persists @security @idor',
    async ({ request }) => {
      const deleteRes = await request.delete('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: TOKENS.facANurse }
      });

      expect(deleteRes.status()).toBe(403);
      const deleteBody = await deleteRes.json();
      expect(deleteBody).toMatchObject({
        errorCode: 'RBAC_INSUFFICIENT_ROLE',
        requiredRole: 'ADMIN',
        actualRole: 'NURSE'
      });

      // Confirm backend did NOT execute deletion before returning 403
      const verifyRes = await request.get('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: TOKENS.facAAdmin }
      });
      expect(verifyRes.status()).toBe(200);
      const record = await verifyRes.json();
      expect(record.recordId).toBe('REC-A-101');
    }
  );

  test(
    'blocks Cross-Tenant destructive DELETE: Facility B Admin cannot delete Facility A patient record @security @idor',
    async ({ request }) => {
      const response = await request.delete('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: TOKENS.facBAdmin }
      });

      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
    }
  );

  test(
    'permits authorized same-tenant Nurse read and Admin revenue/delete operations (positive RBAC control) @security @smoke',
    async ({ request }) => {
      // Nurse reads same-tenant clinical record -> 200 OK
      const nurseReadRes = await request.get('tenants/FAC-A-DN/records/REC-A-101', {
        headers: { Authorization: TOKENS.facANurse }
      });
      expect(nurseReadRes.status()).toBe(200);
      const rec = await nurseReadRes.json();
      expect(rec).toMatchObject({ recordId: 'REC-A-101', facilityId: 'FAC-A-DN' });

      // Admin reads same-tenant revenue report -> 200 OK
      const revenueRes = await request.get('tenants/FAC-A-DN/reports/revenue', {
        headers: { Authorization: TOKENS.facAAdmin }
      });
      expect(revenueRes.status()).toBe(200);
      const rev = await revenueRes.json();
      expect(rev).toMatchObject({ facilityId: 'FAC-A-DN', grossRevenueUsd: 184500 });

      // Admin deletes same-tenant disposable test record -> 200 OK
      const adminDelRes = await request.delete('tenants/FAC-A-DN/records/REC-A-999', {
        headers: { Authorization: TOKENS.facAAdmin }
      });
      expect(adminDelRes.status()).toBe(200);
      const delBody = await adminDelRes.json();
      expect(delBody).toMatchObject({ deleted: true, recordId: 'REC-A-999' });
    }
  );
});
