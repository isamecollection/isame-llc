# `isame` Agent Troubleshooting Brief

## 1. Architecture Snapshot
- **Stack:** Payload CMS 3.0 on Next.js App Router, deployed on Netlify, media/assets via Cloudinary.
- **Hybrid Scope:** Combines public/editorial CMS (`Pages`, `Posts`, `Categories`, `Media`, `Settings`) with a collections/legal CRM (`Accounts`, `Clients`, `Payments`, `Agreements`, `LegalCases`, `AuditLog`, `CRMSettings`, `CronState`, and custom `/api/*` + `/crm/(protected)/*` routes).
- **Role System:** Uses collection access helpers (`src/access/*`), permission/active-role helpers (`src/lib/permissions.ts`, `src/lib/getActiveRole.ts`), and client role context/switcher (`src/context/RoleContext.tsx`, `src/components/crm/RoleSwitcher.tsx`).

## 2. Targeted Files by Symptom

### Role Switching, Access Control & Protected CRM Views
- `src/payload.config.ts`
- `src/collections/Users/index.ts`
- `src/access/anyone.ts`, `src/access/authenticated.ts`, `src/access/authenticatedOrPublished.ts`, `src/access/isAdmin.ts`
- `src/lib/getActiveRole.ts`, `src/lib/permissions.ts`
- `src/context/RoleContext.tsx`, `src/components/crm/RoleSwitcher.tsx`
- `src/components/crm/dashboards/AdminDashboard.tsx`
- `src/app/crm/(protected)/reports/collector-collections/page.tsx`
- `src/components/crm/reports/CollectorCollections.tsx`

### Payments, Accounts, Legal & Cron Endpoints
- `src/collections/Accounts.ts`, `src/collections/Clients.ts`, `src/collections/Payments.ts`, `src/collections/Agreements.ts`, `src/collections/LegalCases.ts`, `src/collections/AuditLog.ts`, `src/collections/CRMSettings.ts`, `src/collections/CronState.ts`
- `src/hooks/afterChangePayment.ts`
- `src/app/api/payments/route.ts`, `src/app/api/payments/[id]/void/route.ts`, `src/app/api/payments/void/route.ts`
- `src/app/api/legal/generate/route.ts`, `src/app/api/merge-accounts/route.ts`, `src/app/api/import-accounts/route.ts`, `src/app/api/debug-secret/route.ts`
- `src/app/api/cron/route.ts`, `src/app/api/cron/court-reminders/route.ts`, `src/app/api/cron/fetch-replies/route.ts`

### CMS Content & Revalidation Hooks
- `src/collections/Pages/index.ts` + `src/collections/Pages/hooks/revalidatePage.ts`
- `src/collections/Posts/index.ts` + `src/collections/Posts/hooks/populateAuthors.ts`, `src/collections/Posts/hooks/revalidatePost.ts`
- `src/collections/Categories.ts`, `src/globals/Settings.ts`
- `src/Header/hooks/revalidateHeader.ts`, `src/Footer/hooks/revalidateFooter.ts`, `src/hooks/populatePublishedAt.ts`, `src/hooks/revalidateRedirects.ts`

### Media & Cloudinary
- `src/collections/Media.ts`, `src/collections/AccountDocuments.ts`
- `src/utilities/cloudinary.ts`, `src/utilities/optimizedCloudinaryUrl.ts`
- `src/components/crm/AffidavitUpload.tsx`, `src/components/crm/AvatarUpload.tsx`
- `scripts/migrate-to-cloudinary.ts`, `scripts/fixCloudinaryIds.ts`, `src/scripts/migrate-to-cloudinary.ts`

## 3. High-Risk Failure Modes to Check First
1. **Local API / Route Access Bypass:** Any Payload Local API call or `/api/*` route acting on behalf of a user must enforce authentication and pass `user` with `overrideAccess: false` when user-scoped permissions apply.
2. **Switched Role vs. Authorized Role:** Verify whether `getActiveRole.ts` / `RoleContext.tsx` / `RoleSwitcher.tsx` only changes UI/view filtering or also controls data queries—and confirm server/Payload access checks never trust client-switched role state beyond what the user is authorized to perform.
3. **Cross-Domain Hook & Side-Effect Bleed:** Check whether payment/CRM hooks (`afterChangePayment.ts`) or custom routes mutate balances, statuses, or audit logs unexpectedly, and ensure CMS revalidation hooks (`revalidatePage`, `revalidatePost`, `revalidateHeader`, `revalidateFooter`) don't fire on unrelated CRM mutations.
4. **Destructive / Sensitive Endpoints & Migrations:** Pay extra care around account merging/importing (`merge-accounts`, `import-accounts`), payment voiding (`payments/void`, `payments/[id]/void`), one-off migration routes (`migrate-fix-paid-status`, `migrate-remove-charges`), and `debug-secret`.
5. **Netlify Serverless & Cloudinary:** Ensure uploads (`Media`, `AccountDocuments`, `AffidavitUpload`, `AvatarUpload`) and background/cron routes (`src/app/api/cron/*`) do not rely on writable local disk paths at runtime.

## 4. Agent Rules
- **Read-only diagnosis first:** Only read the files relevant to the reported issue before proposing fixes.
- **No broad repo sweeps:** Do not scan unrelated folders or skill/rule reference docs unless directly needed.
- **Surgical, non-breaking edits:** Fix the specific bug or role issue without refactoring unrelated CMS or CRM modules.
