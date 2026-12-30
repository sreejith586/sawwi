import { ardResponse } from "@/lib/seo/ard";
import { appUrl } from "@/lib/site";

export const GET = () => ardResponse(appUrl());
