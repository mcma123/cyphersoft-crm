export function canViewActivitySubject(
  viewer: { id: string; profileKey: string },
  subjectUserId: string,
) {
  return viewer.profileKey === "admin" || viewer.id === subjectUserId;
}
