import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "../storage";
import { z } from "zod";
import crypto from "crypto";
import { requireRole, getClientIp } from "./shared";

export function registerPublicApiRoutes(app: Express) {
  app.get("/api/api-keys", requireRole("OWNER"), async (req, res) => {
    try {
      const keys = await storage.getApiKeys();
      res.json(keys.map((k) => ({ ...k, keyHash: undefined })));
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  const createApiKeySchema = z.object({
    name: z.string().min(1).max(100),
    scopes: z.array(z.string()).min(1).default(["physicians:read", "referrals:read", "locations:read"]),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  });

  app.post("/api/api-keys", requireRole("OWNER"), async (req, res) => {
    try {
      const { name, scopes, expiresInDays } = createApiKeySchema.parse(req.body);

      const rawKey = `tsk_${crypto.randomBytes(32).toString("hex")}`;
      const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
      const keyPrefix = rawKey.slice(0, 8);

      let expiresAt: Date | undefined;
      if (expiresInDays) {
        expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
      }

      const apiKey = await storage.createApiKey({
        name,
        keyHash,
        keyPrefix,
        scopes: scopes || ["physicians:read", "referrals:read", "locations:read"],
        createdBy: req.session.userId!,
        ...(expiresAt && { expiresAt }),
      });

      await storage.createAuditLog({ userId: req.session.userId!, action: "CREATE_API_KEY", entity: "ApiKey", entityId: apiKey.id, detailJson: { name, scopes, expiresAt: expiresAt?.toISOString() }, ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] || null });
      res.json({ ...apiKey, rawKey, keyHash: undefined });
    } catch (err: any) {
      res.status(400).json({ message: err.message });
    }
  });

  app.post("/api/api-keys/:id/rotate", requireRole("OWNER"), async (req, res) => {
    try {
      const oldKey = await storage.getApiKeyById(req.params.id);
      if (!oldKey) return res.status(404).json({ message: "Not found" });

      await storage.deactivateApiKey(oldKey.id);

      const rawKey = `tsk_${crypto.randomBytes(32).toString("hex")}`;
      const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
      const keyPrefix = rawKey.slice(0, 8);

      const expiresInDays = req.body?.expiresInDays;
      let expiresAt: Date | undefined;
      if (expiresInDays && typeof expiresInDays === "number") {
        expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
      } else if (oldKey.expiresAt) {
        const remainingMs = new Date(oldKey.expiresAt).getTime() - Date.now();
        if (remainingMs > 0) {
          expiresAt = new Date(Date.now() + remainingMs);
        }
      }

      const newApiKey = await storage.createApiKey({
        name: oldKey.name,
        keyHash,
        keyPrefix,
        scopes: oldKey.scopes as string[],
        createdBy: req.session.userId!,
        ...(expiresAt && { expiresAt }),
      });

      await storage.createAuditLog({ userId: req.session.userId!, action: "ROTATE_API_KEY", entity: "ApiKey", entityId: newApiKey.id, detailJson: { oldKeyId: oldKey.id, name: oldKey.name }, ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] || null });
      res.json({ ...newApiKey, rawKey, keyHash: undefined });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/api-keys/:id", requireRole("OWNER"), async (req, res) => {
    try {
      const deactivated = await storage.deactivateApiKey(req.params.id);
      if (!deactivated) return res.status(404).json({ message: "Not found" });
      await storage.createAuditLog({ userId: req.session.userId!, action: "DEACTIVATE_API_KEY", entity: "ApiKey", entityId: req.params.id, detailJson: {}, ipAddress: getClientIp(req), userAgent: req.headers["user-agent"] || null });
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  const requireApiKey = (scope: string) => async (req: Request, res: Response, next: NextFunction) => {
    const apiKeyHeader = req.headers["x-tristar-api-key"] as string;
    if (!apiKeyHeader) return res.status(401).json({ error: "API key required. Set X-TRISTAR-API-KEY header." });

    const keyHash = crypto.createHash("sha256").update(apiKeyHeader).digest("hex");
    const key = await storage.getApiKeyByHash(keyHash);
    if (!key || !key.isActive) return res.status(401).json({ error: "Invalid or inactive API key" });

    if (key.expiresAt && new Date(key.expiresAt) < new Date()) {
      return res.status(401).json({ error: "API key has expired. Please rotate or create a new key." });
    }

    const scopes = (key.scopes as string[]) || [];
    if (!scopes.includes(scope) && !scopes.includes("*")) {
      return res.status(403).json({ error: `Missing scope: ${scope}` });
    }

    await storage.updateApiKeyLastUsed(key.id);
    (req as any).apiKeyId = key.id;
    next();
  };

  app.get("/api/public/physicians", requireApiKey("physicians:read"), async (_req, res) => {
    try {
      const allPhysicians = await storage.getPhysicians();
      res.json({ data: allPhysicians, total: allPhysicians.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/public/physicians/:id", requireApiKey("physicians:read"), async (req, res) => {
    try {
      const phys = await storage.getPhysician(req.params.id);
      if (!phys) return res.status(404).json({ error: "Not found" });
      res.json(phys);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/public/referrals", requireApiKey("referrals:read"), async (_req, res) => {
    try {
      const allReferrals = await storage.getReferrals();
      res.json({ data: allReferrals, total: allReferrals.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/public/locations", requireApiKey("locations:read"), async (_req, res) => {
    try {
      const allLocations = await storage.getLocations();
      res.json({ data: allLocations, total: allLocations.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/public/interactions", requireApiKey("interactions:read"), async (_req, res) => {
    try {
      const allInteractions = await storage.getInteractions();
      res.json({ data: allInteractions, total: allInteractions.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  const webhookReferralSchema = z.object({
    event: z.enum(["referral.created", "referral.updated", "referral.status_changed"]),
    data: z.object({
      externalId: z.string().min(1),
      patientFullName: z.string().optional(),
      patientDob: z.string().optional(),
      patientPhone: z.string().optional(),
      patientAccountNumber: z.string().optional(),
      referralDate: z.string().min(1),
      referringProviderName: z.string().optional(),
      referringProviderNpi: z.string().optional(),
      locationName: z.string().optional(),
      locationId: z.string().optional(),
      status: z.enum(["RECEIVED", "SCHEDULED", "EVAL_COMPLETED", "DISCHARGED", "LOST"]).optional(),
      caseTitle: z.string().optional(),
      caseTherapist: z.string().optional(),
      discipline: z.string().optional(),
      primaryInsurance: z.string().optional(),
      diagnosisCategory: z.string().optional(),
      referralSource: z.string().optional(),
      scheduledVisits: z.number().int().optional(),
      arrivedVisits: z.number().int().optional(),
      dateOfInitialEval: z.string().optional(),
      dischargeDate: z.string().optional(),
      dischargeReason: z.string().optional(),
      customFields: z.record(z.string()).optional(),
    }),
  });

  const webhookProviderSchema = z.object({
    event: z.enum(["provider.created", "provider.updated"]),
    data: z.object({
      npi: z.string().min(1),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      specialty: z.string().optional(),
      credentials: z.string().optional(),
      practiceName: z.string().optional(),
      primaryOfficeAddress: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zip: z.string().optional(),
      phone: z.string().optional(),
      fax: z.string().optional(),
      email: z.string().optional(),
    }),
  });

  const webhookGenericSchema = z.object({
    event: z.string().min(1),
    data: z.record(z.unknown()),
  });

  app.post("/api/public/webhook", requireApiKey("webhook:write"), async (req, res) => {
    try {
      const { event, data } = req.body;
      if (!event || !data) return res.status(400).json({ error: "event and data fields required" });

      const clientIp = getClientIp(req);
      const userAgent = req.headers["user-agent"] || null;
      const apiKeyId = (req as any).apiKeyId;

      if (event === "referral.created" || event === "referral.updated" || event === "referral.status_changed") {
        const parsed = webhookReferralSchema.parse({ event, data });
        const d = parsed.data;

        const existing = await storage.getReferralByExternalId(d.externalId);

        let physicianId: string | null = null;
        if (d.referringProviderNpi) {
          const physician = await storage.getPhysicianByNpi(d.referringProviderNpi);
          if (physician) physicianId = physician.id;
        }

        let locationId = d.locationId || null;
        if (!locationId && d.locationName) {
          const locs = await storage.getLocations();
          const match = locs.find(l => l.name.toLowerCase() === d.locationName!.toLowerCase());
          if (match) locationId = match.id;
        }
        if (!locationId) {
          const locs = await storage.getLocations();
          if (locs.length > 0) locationId = locs[0].id;
        }

        if (existing) {
          const updateFields: Record<string, any> = { updatedAt: new Date() };
          if (d.patientFullName) updateFields.patientFullName = d.patientFullName;
          if (d.patientDob) updateFields.patientDob = d.patientDob;
          if (d.patientPhone) updateFields.patientPhone = d.patientPhone;
          if (d.patientAccountNumber) updateFields.patientAccountNumber = d.patientAccountNumber;
          if (d.status) updateFields.status = d.status;
          if (d.caseTitle) updateFields.caseTitle = d.caseTitle;
          if (d.caseTherapist) updateFields.caseTherapist = d.caseTherapist;
          if (d.discipline) updateFields.discipline = d.discipline;
          if (d.primaryInsurance) updateFields.primaryInsurance = d.primaryInsurance;
          if (d.diagnosisCategory) updateFields.diagnosisCategory = d.diagnosisCategory;
          if (d.referralSource) updateFields.referralSource = d.referralSource;
          if (d.scheduledVisits !== undefined) updateFields.scheduledVisits = d.scheduledVisits;
          if (d.arrivedVisits !== undefined) updateFields.arrivedVisits = d.arrivedVisits;
          if (d.dateOfInitialEval) updateFields.dateOfInitialEval = d.dateOfInitialEval;
          if (d.dischargeDate) updateFields.dischargeDate = d.dischargeDate;
          if (d.dischargeReason) updateFields.dischargeReason = d.dischargeReason;
          if (d.customFields) updateFields.customFields = d.customFields;
          if (physicianId) updateFields.physicianId = physicianId;
          if (locationId) updateFields.locationId = locationId;

          await storage.updateReferralById(existing.id, updateFields);
          await storage.createAuditLog({ userId: "system", action: "WEBHOOK_REFERRAL_UPDATED", entity: "Referral", entityId: existing.id, detailJson: { externalId: d.externalId, event, fieldsUpdated: Object.keys(updateFields) }, ipAddress: clientIp, userAgent });

          return res.json({ received: true, event, action: "updated", referralId: existing.id, externalId: d.externalId });
        } else {
          const referral = await storage.createReferral({
            physicianId,
            locationId: locationId!,
            referringProviderName: d.referringProviderName || null,
            referringProviderNpi: d.referringProviderNpi || null,
            referralDate: d.referralDate,
            patientFullName: d.patientFullName || null,
            patientDob: d.patientDob || null,
            patientPhone: d.patientPhone || null,
            patientAccountNumber: d.patientAccountNumber || null,
            caseTitle: d.caseTitle || null,
            caseTherapist: d.caseTherapist || null,
            discipline: d.discipline || null,
            primaryInsurance: d.primaryInsurance || null,
            diagnosisCategory: d.diagnosisCategory || null,
            referralSource: d.referralSource || "HealthProAI",
            status: d.status || "RECEIVED",
            dateOfInitialEval: d.dateOfInitialEval || null,
            dischargeDate: d.dischargeDate || null,
            dischargeReason: d.dischargeReason || null,
            scheduledVisits: d.scheduledVisits || 0,
            arrivedVisits: d.arrivedVisits || 0,
            customFields: d.customFields || null,
            externalId: d.externalId,
          } as any);

          await storage.createAuditLog({ userId: "system", action: "WEBHOOK_REFERRAL_CREATED", entity: "Referral", entityId: referral.id, detailJson: { externalId: d.externalId, event, physicianLinked: !!physicianId }, ipAddress: clientIp, userAgent });

          return res.status(201).json({ received: true, event, action: "created", referralId: referral.id, externalId: d.externalId });
        }
      }

      if (event === "provider.created" || event === "provider.updated") {
        const parsed = webhookProviderSchema.parse({ event, data });
        const d = parsed.data;

        const existing = await storage.getPhysicianByNpi(d.npi);
        if (existing) {
          const updateFields: Record<string, any> = { updatedAt: new Date() };
          if (d.firstName) updateFields.firstName = d.firstName;
          if (d.lastName) updateFields.lastName = d.lastName;
          if (d.specialty) updateFields.specialty = d.specialty;
          if (d.credentials) updateFields.credentials = d.credentials;
          if (d.practiceName) updateFields.practiceName = d.practiceName;
          if (d.primaryOfficeAddress) updateFields.primaryOfficeAddress = d.primaryOfficeAddress;
          if (d.city) updateFields.city = d.city;
          if (d.state) updateFields.state = d.state;
          if (d.zip) updateFields.zip = d.zip;
          if (d.phone) updateFields.phone = d.phone;
          if (d.fax) updateFields.fax = d.fax;
          if (d.email) updateFields.email = d.email;

          await storage.updatePhysician(existing.id, updateFields);
          await storage.createAuditLog({ userId: "system", action: "WEBHOOK_PROVIDER_UPDATED", entity: "Physician", entityId: existing.id, detailJson: { npi: d.npi, event, fieldsUpdated: Object.keys(updateFields) }, ipAddress: clientIp, userAgent });

          return res.json({ received: true, event, action: "updated", physicianId: existing.id, npi: d.npi });
        } else {
          if (!d.firstName || !d.lastName) {
            return res.status(400).json({ error: "firstName and lastName required to create a new provider" });
          }
          const physician = await storage.createPhysician({
            firstName: d.firstName,
            lastName: d.lastName,
            npi: d.npi,
            specialty: d.specialty || null,
            credentials: d.credentials || null,
            practiceName: d.practiceName || null,
            primaryOfficeAddress: d.primaryOfficeAddress || null,
            city: d.city || null,
            state: d.state || null,
            zip: d.zip || null,
            phone: d.phone || null,
            fax: d.fax || null,
            email: d.email || null,
          } as any);

          await storage.createAuditLog({ userId: "system", action: "WEBHOOK_PROVIDER_CREATED", entity: "Physician", entityId: physician.id, detailJson: { npi: d.npi, event }, ipAddress: clientIp, userAgent });

          return res.status(201).json({ received: true, event, action: "created", physicianId: physician.id, npi: d.npi });
        }
      }

      await storage.createAuditLog({
        userId: "system",
        action: "WEBHOOK_RECEIVED",
        entity: "Webhook",
        entityId: apiKeyId,
        detailJson: { event, dataKeys: Object.keys(data) },
        ipAddress: clientIp,
        userAgent,
      });

      res.json({ received: true, event, action: "logged" });
    } catch (err: any) {
      if (err.name === "ZodError") {
        return res.status(400).json({ error: "Validation failed", details: err.errors });
      }
      res.status(500).json({ error: err.message });
    }
  });
}
