CREATE TABLE "JobAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "postId" TEXT,
    "recipientId" TEXT,
    "jobId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'info',
    "groupJid" TEXT,
    "mediaId" TEXT,
    "messageId" TEXT,
    "error" TEXT,
    "durationMs" INTEGER,
    "detail" TEXT,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
