/**
 * Placeholder payment repository.
 *
 * Always reports a successful capture and never calls a real payment gateway.
 */
export class PaymentRepo {
    async capture(_ride: any) {
        return true;
    }
}
