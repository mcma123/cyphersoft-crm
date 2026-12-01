import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";

type OrganizationOption = {
  id: string;
  name: string;
  ownerName: string;
  status: string;
  region: string;
};

type OrganogramResult = {
  organization: {
    id: string;
    name: string;
    type: string;
    region: string;
    employeeCount: number;
    ownerName: string;
  };
  buckets: Array<{
    label: string;
    contacts: Array<{
      id: string;
      fullName: string;
      position: string;
      department: string | null;
      decisionRole: string | null;
      influenceLevel: string | null;
      isPrimaryForOrganization: boolean;
      preferredCommunicationMethod: string | null;
      notes: string | null;
    }>;
  }>;
  process: {
    id: string;
    initiator: string;
    evaluator: string;
    budgetOwner: string;
    signOff: string;
    influencer: string;
    process: string;
    expectedDecisionAt: string | null;
    risks: string | null;
  } | null;
};

export function useOrganogramPage() {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("organogram", "view");
  const canEdit = can("organogram", "edit");
  const [organizationId, setOrganizationId] = useState<string>("");
  const ensureSeedData = useMutation(api.organizations.ensureSeedData);

  const organizationOptions = useQuery(api.organizations.listOrganizationOptions, canView ? {} : "skip") as
    | OrganizationOption[]
    | undefined;
  const organogram = useQuery(
    api.contacts.getOrganogram,
    canView && organizationId ? { organizationId: organizationId as never } : "skip",
  ) as OrganogramResult | undefined;
  const upsertDecisionProcess = useMutation(api.contacts.upsertOrganizationDecisionProcess);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  useEffect(() => {
    if (!organizationOptions?.length) {
      return;
    }

    if (!organizationId || !organizationOptions.some((organization) => organization.id === organizationId)) {
      setOrganizationId(organizationOptions[0].id);
    }
  }, [organizationId, organizationOptions]);

  async function handleUpsertDecisionProcess(values: Record<string, string>) {
    if (!organizationId) {
      return;
    }

    await upsertDecisionProcess({
      organizationId: organizationId as never,
      initiator: values.initiator,
      evaluator: values.evaluator,
      budgetOwner: values.budgetOwner,
      signOff: values.signOff,
      influencer: values.influencer,
      process: values.process,
      expectedDecisionAt: values.expectedDecisionAt || undefined,
      risks: values.risks || undefined,
    });
  }

  return {
    canView,
    canEdit,
    isSessionLoading,
    organizationId,
    setOrganizationId,
    organizationOptions: organizationOptions ?? [],
    organogram,
    handleUpsertDecisionProcess,
  };
}
