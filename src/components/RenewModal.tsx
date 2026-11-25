import React, { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Button, Input, Modal, Select } from "./ui";
import { ClientRecord, RenewClientInput } from "../types";
import { computeExpirationDate } from "../lib/api";

export function RenewModal({
  open,
  onClose,
  client,
  onRenew,
}: {
  open: boolean;
  onClose: () => void;
  client: ClientRecord | null;
  onRenew: (id: number, input: RenewClientInput) => Promise<void>;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { isDirty, isSubmitting },
  } = useForm<RenewClientInput>({
    defaultValues: {
      io_date_issued: todayStr,
      notice_of_fsi: "Compliant",
      inspection_team: "",
      fsic_number: "",
      fsic_date_issued: todayStr,
      expiration_date: computeExpirationDate(todayStr),
    },
  });

  useEffect(() => {
    if (open && client) {
      reset({
        io_date_issued: todayStr,
        notice_of_fsi: "Compliant",
        inspection_team: client.inspection_team || "",
        fsic_number: "",
        fsic_date_issued: todayStr,
        expiration_date: computeExpirationDate(todayStr),
      });
    }
  }, [open, client, reset, todayStr]);

  const fsicDate = watch("fsic_date_issued");
  useEffect(() => {
    const autoExp = computeExpirationDate(fsicDate);
    if (autoExp) {
      setValue("expiration_date", autoExp);
    }
  }, [fsicDate, setValue]);

  if (!client) return null;

  const onSubmit = async (values: RenewClientInput) => {
    await onRenew(client.id, values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      windowTitle="Renew FSIC"
      title={client.business_name}
      description={`Current FSIC (${client.fsic_number || "N/A"}) will be archived to Renewal History and reminder status will reset for the new cycle.`}
      dirty={isDirty}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              New IO Date Issued *
            </label>
            <Input
              type="date"
              required
              {...register("io_date_issued", { required: true })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Notice of FSI *
            </label>
            <Select {...register("notice_of_fsi")}>
              <option value="Compliant">Compliant</option>
              <option value="Pending">Pending</option>
              <option value="Notice to Comply">Notice to Comply</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              Inspection Team *
            </label>
            <Input
              required
              placeholder="SFO1 Bautista / FO2 Dizon"
              {...register("inspection_team", { required: true })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              New FSIC Number *
            </label>
            <Input
              required
              placeholder="FSIC-2027-0100"
              {...register("fsic_number", { required: true })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              New FSIC Date Issued *
            </label>
            <Input
              type="date"
              required
              {...register("fsic_date_issued", { required: true })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-fg">
              New Expiration Date (+1 Year)
            </label>
            <Input type="date" {...register("expiration_date")} />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            Archive Old Cycle &amp; Renew FSIC
          </Button>
        </div>
      </form>
    </Modal>
  );
}
