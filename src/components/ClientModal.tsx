import React, { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { CertificateType, ClientInput, ClientRecord } from "../types";
import { computeExpirationDate } from "../lib/api";

const clientSchema = z.object({
  record_number: z.string().min(1, "Number is required"),
  id_number: z.string().min(1, "ID Number is required"),
  business_name: z.string().min(1, "Business Name is required"),
  owner_name: z.string().min(1, "Owner/Representative Name is required"),
  mobile_number: z.string(),
  address: z.string(),
  occupancy_type: z.string(),
  certificate_type: z.string(),
  io_date_issued: z.string(),
  notice_of_fsi: z.string(),
  inspection_team: z.string(),
  fsic_number: z.string(),
  fsic_date_issued: z.string(),
  expiration_date: z.string(),
  notes: z.string(),
});

type ClientFormValues = z.infer<typeof clientSchema>;

export function ClientModal({
  open,
  onClose,
  initialRecord,
  defaultCertificateType = "FSIC_BUSINESS",
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  initialRecord?: ClientRecord | null;
  defaultCertificateType?: CertificateType;
  onSave: (input: ClientInput) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
    defaultValues: {
      record_number: "",
      id_number: "",
      business_name: "",
      owner_name: "",
      mobile_number: "",
      address: "",
      occupancy_type: "Business",
      certificate_type: defaultCertificateType,
      io_date_issued: "",
      notice_of_fsi: "Passed",
      inspection_team: "",
      fsic_number: "",
      fsic_date_issued: "",
      expiration_date: "",
      notes: "",
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        record_number: initialRecord?.record_number || "",
        id_number: initialRecord?.id_number || "",
        business_name: initialRecord?.business_name || "",
        owner_name: initialRecord?.owner_name || "",
        mobile_number: initialRecord?.mobile_number || "",
        address: initialRecord?.address || "",
        occupancy_type: initialRecord?.occupancy_type || "Business",
        certificate_type:
          initialRecord?.certificate_type || defaultCertificateType,
        io_date_issued: initialRecord?.io_date_issued || "",
        notice_of_fsi: initialRecord?.notice_of_fsi || "Passed",
        inspection_team: initialRecord?.inspection_team || "",
        fsic_number: initialRecord?.fsic_number || "",
        fsic_date_issued: initialRecord?.fsic_date_issued || "",
        expiration_date: initialRecord?.expiration_date || "",
        notes: initialRecord?.notes || "",
      });
    }
  }, [open, initialRecord, defaultCertificateType, reset]);

  const fsicDateIssued = watch("fsic_date_issued");
  const currentExpirationDate = watch("expiration_date");

  useEffect(() => {
    if (!fsicDateIssued) return;
    if (
      initialRecord &&
      fsicDateIssued === (initialRecord.fsic_date_issued || "") &&
      currentExpirationDate === (initialRecord.expiration_date || "")
    ) {
      return;
    }
    const autoExp = computeExpirationDate(fsicDateIssued);
    if (autoExp) {
      setValue("expiration_date", autoExp, { shouldDirty: false });
    }
  }, [fsicDateIssued, currentExpirationDate, initialRecord, setValue]);

  const onSubmit = async (values: ClientFormValues) => {
    await onSave({
      record_number: values.record_number,
      id_number: values.id_number,
      business_name: values.business_name,
      owner_name: values.owner_name,
      mobile_number: values.mobile_number,
      address: values.address,
      occupancy_type: values.occupancy_type,
      certificate_type: values.certificate_type,
      io_date_issued: values.io_date_issued || null,
      notice_of_fsi: values.notice_of_fsi,
      inspection_team: values.inspection_team,
      fsic_number: values.fsic_number,
      fsic_date_issued: values.fsic_date_issued || null,
      expiration_date: values.expiration_date || null,
      notes: values.notes,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialRecord ? "Edit Client & FSIC Record" : "New Client Record"}
      description="All records are saved locally on this station PC."
      dirty={isDirty}
      maxWidthClass="w-[min(700px,95vw)]"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Number *
            </label>
            <Input placeholder="#046" {...register("record_number")} />
            {errors.record_number && (
              <p className="mt-1 text-xs text-danger">
                {errors.record_number.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              ID Number *
            </label>
            <Input placeholder="ID-2026-105" {...register("id_number")} />
            {errors.id_number && (
              <p className="mt-1 text-xs text-danger">
                {errors.id_number.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Workspace Category
            </label>
            <Select {...register("certificate_type")}>
              <option value="FSIC_BUSINESS">FSIC for Business</option>
              <option value="FSIC_OCCUPANCY">FSIC for Occupancy</option>
              <option value="FSEC">FSEC</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Type of Occupancy
            </label>
            <Select {...register("occupancy_type")}>
              <option value="Business">Business</option>
              <option value="Mercantile">Mercantile</option>
              <option value="Storage">Storage</option>
              <option value="Industrial">Industrial</option>
              <option value="Assembly">Assembly</option>
              <option value="Educational">Educational</option>
              <option value="Residential">Residential</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Business Name *
            </label>
            <Input
              placeholder="Metro Hardware Corp."
              {...register("business_name")}
            />
            {errors.business_name && (
              <p className="mt-1 text-xs text-danger">
                {errors.business_name.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Name of Owner / Representative *
            </label>
            <Input placeholder="Roberto Lim" {...register("owner_name")} />
            {errors.owner_name && (
              <p className="mt-1 text-xs text-danger">
                {errors.owner_name.message}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Phone / Mobile Number
            </label>
            <Input placeholder="09175550199" {...register("mobile_number")} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-fg">
            Business Address
          </label>
          <Input
            placeholder="142 Rizal Ave., Brgy. Poblacion"
            {...register("address")}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              IO Date Issued
            </label>
            <Input type="date" {...register("io_date_issued")} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Notice of FSI
            </label>
            <Select {...register("notice_of_fsi")}>
              <option value="Passed">Passed</option>
              <option value="Comply-FSI">Comply-FSI</option>
              <option value="Notice to Comply">Notice to Comply</option>
              <option value="Notice to Correct Violation">
                Notice to Correct Violation
              </option>
              <option value="Pending Inspection">Pending Inspection</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Inspection Team
            </label>
            <Input
              placeholder="FO2 Dizon / FO1 Ramos"
              {...register("inspection_team")}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              FSIC / FSEC Number
            </label>
            <Input placeholder="FSIC-26-0218" {...register("fsic_number")} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              FSIC Date Issued
            </label>
            <Input type="date" {...register("fsic_date_issued")} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Expiration Date (+1 Year Auto)
            </label>
            <Input type="date" {...register("expiration_date")} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-fg">
            Staff Note
          </label>
          <Textarea
            rows={2}
            placeholder="Station staff notes, observations, or follow-up instructions..."
            {...register("notes")}
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {initialRecord ? "Save Changes" : "Create Client Record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
