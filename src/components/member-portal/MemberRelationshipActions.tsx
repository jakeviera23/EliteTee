import { canDirectMessageMember, type MemberRelationshipContext } from "../../lib/memberRelationships";

type MemberRelationshipActionsProps = {
  otherUserId: string;
  context: MemberRelationshipContext | null;
  onMessage?: () => void;
};

export function MemberRelationshipActions({
  otherUserId,
  context,
  onMessage,
}: MemberRelationshipActionsProps) {
  if (!context?.currentUserId || !otherUserId || !onMessage ||
      !canDirectMessageMember(context.currentUserId, otherUserId)) {
    return null;
  }

  return (
    <button type="button" className="et-btn et-btn--forest" onClick={onMessage}>
      Message
    </button>
  );
}
