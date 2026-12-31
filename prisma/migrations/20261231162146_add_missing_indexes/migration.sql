-- CreateIndex
CREATE INDEX "request_interests_serviceProviderId_idx" ON "request_interests"("serviceProviderId");

-- CreateIndex
CREATE INDEX "requests_clientId_createdAt_idx" ON "requests"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "requests_providerId_createdAt_idx" ON "requests"("providerId", "createdAt");

-- CreateIndex
CREATE INDEX "requests_isPublic_status_tradeId_idx" ON "requests"("isPublic", "status", "tradeId");

-- CreateIndex
CREATE INDEX "requests_status_updatedAt_idx" ON "requests"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "reviews_serviceProviderId_idx" ON "reviews"("serviceProviderId");

-- CreateIndex
CREATE INDEX "reviews_revieweeUserId_direction_status_idx" ON "reviews"("revieweeUserId", "direction", "status");
