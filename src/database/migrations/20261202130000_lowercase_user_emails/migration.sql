-- Account emails are compared case-insensitively: store them trimmed and lowercased.
UPDATE "User" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
