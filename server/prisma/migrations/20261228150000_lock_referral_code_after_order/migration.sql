UPDATE `Profile` AS profile
SET
  profile.`referredByCode` = (
    SELECT `Order`.`referralCodeUsed`
    FROM `Order`
    WHERE
      `Order`.`userId` = profile.`userId`
      AND `Order`.`referralCodeUsed` IS NOT NULL
      AND TRIM(`Order`.`referralCodeUsed`) <> ''
    ORDER BY `Order`.`createdAt` ASC, `Order`.`id` ASC
    LIMIT 1
  ),
  profile.`referralCodeUsedForOrder` = TRUE
WHERE
  profile.`referralCodeUsedForOrder` = FALSE
  AND EXISTS (
    SELECT 1
    FROM `Order`
    WHERE
      `Order`.`userId` = profile.`userId`
      AND `Order`.`referralCodeUsed` IS NOT NULL
      AND TRIM(`Order`.`referralCodeUsed`) <> ''
  );
