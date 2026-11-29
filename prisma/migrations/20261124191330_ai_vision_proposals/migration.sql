-- CreateTable
CREATE TABLE "AiVisionProposal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productId" TEXT,
    "mediaId" TEXT,
    "proposal" TEXT NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
