type TaskAccessActor = {
  id: string;
  fullName: string;
  username: string;
  profileKey: string;
};

type TaskOwnership = {
  ownerUserId?: string | null;
  ownerName: string;
};

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

export function canDeleteAnyTask(profileKey: string) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export function isTaskOwnedByActor(actor: TaskAccessActor, task: TaskOwnership) {
  if (task.ownerUserId) {
    return task.ownerUserId === actor.id;
  }

  const ownerName = normalizeIdentity(task.ownerName);
  return (
    ownerName.length > 0 &&
    [actor.fullName, actor.username].some((reference) => normalizeIdentity(reference) === ownerName)
  );
}

export function canActorDeleteTask(actor: TaskAccessActor, task: TaskOwnership) {
  return canDeleteAnyTask(actor.profileKey) || isTaskOwnedByActor(actor, task);
}
