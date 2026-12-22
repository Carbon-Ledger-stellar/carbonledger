/** BullMQ queue holding IPFS uploads/pins that failed all inline retries (#1693). */
export const IPFS_RETRY_QUEUE = "carbonledger-ipfs-retry";

export const IpfsRetryJob = {
  /** Re-upload file bytes with pinFileToIPFS (no CID obtained yet). */
  UPLOAD: "ipfs_upload_retry",
  /** Re-run pinByHash for a CID that was uploaded but not pinned. */
  PIN: "ipfs_pin_retry",
} as const;

/** BullMQ-level retry policy for queued jobs: 5 attempts, exponential from 60 s. */
export const IPFS_RETRY_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential" as const, delay: 60_000 },
  removeOnComplete: 1000,
  removeOnFail: false,
};

export interface IpfsUploadRetryPayload {
  fileRecordId: string;
  fileName: string;
  fileType: string;
  /** File bytes, base64-encoded so the payload survives JSON serialisation. */
  contentBase64: string;
}

export interface IpfsPinRetryPayload {
  fileRecordId: string;
}
