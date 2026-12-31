import { ClubSnapshot, Privileges } from "./MembershipGuide";
import { Hero } from "./Hero";
import { PortalProductPreview } from "./PortalProductPreview";
import { ModernGolfer } from "./ModernGolfer";

export function EditorialSpread() {
  return (
    <div className="editorial-spread">
      <Hero />
      <ClubSnapshot />
      <PortalProductPreview />
      <Privileges />
      <ModernGolfer />
    </div>
  );
}
