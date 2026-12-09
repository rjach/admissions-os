import { Button, buttonVariants, FormMessage, Skeleton } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ExternalLink } from 'lucide-react';
import { ComingLaterState, ErrorState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { requestCardCheckout } from '@/lib/billing-actions';
import { billingCheckoutQueryOptions, billingKeys, isPaymentPageUrl } from '@/lib/billing-api';
import { restrictionMessage } from '@/lib/restricted-errors';

const NOT_SWITCHED_ON =
  'Card payment is not switched on for Admissions OS yet. Pay by bank transfer against your invoice, or contact Admissions OS.';

/** The sentence for a refused request for a payment page. */
function checkoutFailureText(error: unknown): string {
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof ApiError && error.code === 'unavailable') return NOT_SWITCHED_ON;
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Your organisation pays by bank transfer against our VAT invoice, not by card.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'No plan is set up yet, so there is nothing to pay by card.';
  }
  return 'Could not ask for the payment page. Check your connection and try again.';
}

/** On the card rail while card payment is switched off for Admissions OS. */
export function CardPaymentUnavailable() {
  return (
    <ComingLaterState title="Card payment is not available yet" description={NOT_SWITCHED_ON} />
  );
}

function OpenPaymentPage({ url }: { url: string }) {
  if (!isPaymentPageUrl(url)) {
    return (
      <FormMessage>
        The payment page address was not as expected, so it is not offered. Ask for a new one, or
        contact Admissions OS.
      </FormMessage>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      // The payment page must not be able to reach back into this one.
      rel="noopener noreferrer"
      className={buttonVariants({})}
    >
      <ExternalLink aria-hidden="true" />
      Open the payment page
    </a>
  );
}

/**
 * The owner's "Pay by card" on the Dodo rail, shown only when the billing
 * overview says card payment is available. Asking prepares a hosted
 * payment page on Dodo Payments in the background; this asks again until it
 * is ready, then offers it to open in a new tab. The address is only ever the
 * one the API returned.
 */
export function CardPayment() {
  const queryClient = useQueryClient();
  const checkout = useQuery(billingCheckoutQueryOptions);
  const request = useMutation({
    mutationFn: requestCardCheckout,
    onSuccess: (result) => {
      queryClient.setQueryData(billingKeys.checkout(), {
        state: result.state,
        checkoutUrl: result.checkoutUrl,
      });
    },
  });

  if (checkout.isPending) {
    return (
      <div role="status" aria-label="Loading card payment" className="p-4">
        <Skeleton className="h-(--control-h) w-36" />
      </div>
    );
  }
  if (checkout.isError) {
    // Switched off after the page loaded: the overview said it was available.
    if (checkout.error instanceof ApiError && checkout.error.code === 'unavailable') {
      return <CardPaymentUnavailable />;
    }
    return <ErrorState error={checkout.error} onRetry={() => void checkout.refetch()} />;
  }

  const { state, checkoutUrl } = checkout.data;
  return (
    <div className="grid gap-3 p-4">
      {state === 'pending' ? (
        <p role="status" className="text-muted-foreground text-[13px]">
          Preparing the payment page on Dodo Payments. This usually takes a few seconds.
        </p>
      ) : null}
      {state === 'failed' ? (
        <FormMessage>
          The payment page could not be prepared. Try again, or pay by bank transfer against your
          invoice.
        </FormMessage>
      ) : null}
      {request.isError ? <FormMessage>{checkoutFailureText(request.error)}</FormMessage> : null}
      <div className="flex flex-wrap items-center gap-2">
        {state === 'ready' && checkoutUrl ? (
          <OpenPaymentPage url={checkoutUrl} />
        ) : (
          <Button
            onClick={() => request.mutate()}
            pending={request.isPending || state === 'pending'}
          >
            <CreditCard aria-hidden="true" />
            {request.isPending || state === 'pending'
              ? 'Preparing the payment page'
              : 'Pay by card'}
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-[13px] leading-snug">
        The payment page is run by Dodo Payments and opens in a new tab. Card details are entered on
        Dodo’s page, not in Admissions OS. It charges your plan once for each open branch.
      </p>
    </div>
  );
}
