import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens } from "@forkfirst/db";
import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Nodemailer from "next-auth/providers/nodemailer";
import { appDb, appTransports } from "@/lib/db";
import { githubEnabled, siteUrl } from "@/lib/env";

const SESSION_DAYS = 30;
const MAGIC_LINK_SECONDS = 15 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(appDb(), {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  }),
  session: { strategy: "database", maxAge: SESSION_DAYS * 24 * 3600 },
  trustHost: true,
  pages: {
    signIn: "/sign-in",
    verifyRequest: "/sign-in/check-email",
    error: "/sign-in",
  },
  providers: [
    // read:user only. Repos for the optional language pre-fill come from public data.
    ...(githubEnabled() ? [GitHub({ authorization: { params: { scope: "read:user" } } })] : []),
    Nodemailer({
      // Auth.js requires a server value. It is never used: sendVerificationRequest below sends through the email transport.
      server: "smtp://unused.invalid:25",
      maxAge: MAGIC_LINK_SECONDS,
      from: process.env.ALERT_FROM_EMAIL,
      sendVerificationRequest: async ({ identifier, url }) => {
        const email = appTransports().email;
        if (!email) throw new Error("email is not configured on this server");
        const result = await email.send({
          to: identifier,
          subject: "Your ForkFirst sign-in link",
          text: `Sign in to ForkFirst: ${url}\n\nThe link expires in 15 minutes. If you did not ask for it, ignore this email.\n\nForkFirst is free and open source. ${siteUrl()}`,
          html: `<p>Sign in to ForkFirst:</p><p><a href="${url}">Sign in</a></p><p>The link expires in 15 minutes. If you did not ask for it, ignore this email.</p>`,
          headers: {},
        });
        if (!result.ok) throw new Error(`sign-in email failed: ${result.reason}`);
      },
    }),
  ],
  callbacks: {
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
});
