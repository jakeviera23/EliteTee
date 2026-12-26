import { Hero } from "./Hero";
import { PortalProductPreview } from "./PortalProductPreview";
import { ModernGolfer } from "./ModernGolfer";

export function EditorialSpread() {
  return (
    <div className="editorial-spread">
      <Hero />
      <PortalProductPreview />
      <ModernGolfer />
    </div>
  );
}
