import React from 'react';
import { isSafeHttpUrl } from '../lib/format.ts';
import { resolveExternalLink } from '../lib/deepLinks.ts';

interface ExternalAppLinkProps
  extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'target' | 'rel'> {
  url: string | undefined;
  androidPackage?: string;
  children: React.ReactNode;
}

/**
 * Renders an external link that automatically launches the verified native
 * Android app (with S.browser_fallback_url if not installed) on Android
 * devices, and opens cleanly in a new browser tab for web-only services or
 * non-Android platforms.
 */
export const ExternalAppLink: React.FC<ExternalAppLinkProps> = ({
  url,
  androidPackage,
  title,
  children,
  ...rest
}) => {
  if (!isSafeHttpUrl(url)) return null;
  const resolved = resolveExternalLink(url, androidPackage);

  return (
    <a
      {...rest}
      href={resolved.href}
      target={resolved.isNativeIntent ? undefined : '_blank'}
      rel={resolved.isNativeIntent ? undefined : 'noopener noreferrer'}
      title={
        title ??
        (resolved.isNativeIntent && resolved.appName
          ? `Open in ${resolved.appName} app`
          : undefined)
      }
    >
      {children}
    </a>
  );
};
