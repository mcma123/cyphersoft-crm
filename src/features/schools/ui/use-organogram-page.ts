import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";

type SchoolOption = {
  id: string;
  name: string;
  ownerName: string;
  status: string;
  region: string;
};

type OrganogramResult = {
  school: {
    id: string;
    name: string;
    type: string;
    region: string;
    learnerCount: number;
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
      isPrimaryForSchool: boolean;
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
  const [schoolId, setSchoolId] = useState<string>("");
  const ensureSeedData = useMutation(api.schools.ensureSeedData);

  const schoolOptions = useQuery(api.schools.listSchoolOptions, canView ? {} : "skip") as
    | SchoolOption[]
    | undefined;
  const organogram = useQuery(
    api.contacts.getOrganogram,
    canView && schoolId ? { schoolId: schoolId as never } : "skip",
  ) as OrganogramResult | undefined;
  const upsertDecisionProcess = useMutation(api.contacts.upsertSchoolDecisionProcess);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  useEffect(() => {
    if (!schoolOptions?.length) {
      return;
    }

    if (!schoolId || !schoolOptions.some((school) => school.id === schoolId)) {
      setSchoolId(schoolOptions[0].id);
    }
  }, [schoolId, schoolOptions]);

  async function handleUpsertDecisionProcess(values: Record<string, string>) {
    if (!schoolId) {
      return;
    }

    await upsertDecisionProcess({
      schoolId: schoolId as never,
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
    schoolId,
    setSchoolId,
    schoolOptions: schoolOptions ?? [],
    organogram,
    handleUpsertDecisionProcess,
  };
}
