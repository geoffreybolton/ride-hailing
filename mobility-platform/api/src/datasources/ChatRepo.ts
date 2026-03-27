/**
 * Placeholder chat repository.
 *
 * Echoes messages back with a synthetic ID and timestamp, without any persistence.
 */
export class ChatRepo {
    /**
     * Creates a message by adding an ID and sentAt ISO timestamp.
     */
    async create(msg: any) {
        return {
            id: String(Date.now()),
            ...msg,
            sentAt: new Date().toISOString()
        };
    }
}
