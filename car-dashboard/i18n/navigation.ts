import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

// Локаль-осведомлённые Link/useRouter/usePathname/redirect — используем их
// вместо next/link и next/navigation везде в компонентах, чтобы ссылки сами
// подставляли текущий локаль (или не подставляли для дефолтного en).
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
