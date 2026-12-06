import { GithubIcon } from "@webstudio-is/icons";
import { brand } from "./brand";

/** Social profiles of the upstream vendor do not apply to this brand. */
export const socialLinks: ReadonlyArray<{
  label: string;
  url: string;
  icon: React.ReactNode;
}> = [];

export const help = [
  {
    label: "Source code",
    url: brand.sourceCodeUrl,
    icon: <GithubIcon />,
  },
] as const;
