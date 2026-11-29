'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { IntegratedBakery } from './integrated-bakery';
import {
  hostedApi,
  hostedMediaCall,
  hostedImage,
} from '../../lib/preorder/hosted-client';
import { transferSharedImage } from '../../lib/admin/image-transfer';
import type { BakeryRuntime } from '../../lib/preorder/runtime';
type PaymentProps = Parameters<NonNullable<BakeryRuntime['payment']>>[0] & {
  publishableKey: string;
};
function PaymentForm({ onUpdate }: { onUpdate: () => Promise<void> }) {
  const stripe = useStripe(),
    elements = useElements(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current || !stripe || !elements) return;
        lock.current = true;
        setBusy(true);
        setMessage('');
        try {
          const { error } = await stripe.confirmPayment({
            elements,
            confirmParams: { return_url: window.location.origin + '/preorder' },
            redirect: 'if_required',
          });
          if (error)
            setMessage(
              error.type === 'card_error' || error.type === 'validation_error'
                ? 'Your card could not be confirmed. Check the original payment status before retrying.'
                : 'Payment confirmation is uncertain. Check the original payment status.',
            );
          await onUpdate();
        } catch {
          setMessage(
            'Payment confirmation is uncertain. Check the original payment status.',
          );
        } finally {
          lock.current = false;
          setBusy(false);
        }
      }}
    >
      <PaymentElement options={{ layout: 'tabs' }} />
      <p className="fine">Stripe test mode. Use test card details only.</p>
      {message && <p role="status">{message}</p>}
      <button className="primary" disabled={busy || !stripe || !elements}>
        {busy ? 'Confirming payment…' : 'Pay for this test order'}
      </button>
    </form>
  );
}
function HostedPayment({
  menuId,
  orderId,
  accessToken,
  publishableKey,
  onUpdate,
}: PaymentProps) {
  const [secret, setSecret] = useState<string>(),
    [message, setMessage] = useState('Preparing secure payment…');
  const stripe = useMemo(
    () =>
      /^pk_test_[A-Za-z0-9]+$/.test(publishableKey)
        ? loadStripe(publishableKey)
        : null,
    [publishableKey],
  );
  useEffect(() => {
    let canceled = false;
    hostedApi<{ clientSecret?: string }>('payment-action', {
      menuId,
      orderId,
      accessToken,
    })
      .then((value) => {
        if (canceled) return;
        if (value.clientSecret) setSecret(value.clientSecret);
        else
          setMessage('Check payment status to continue this original order.');
      })
      .catch(() => {
        if (!canceled)
          setMessage(
            'Secure payment is temporarily unavailable. Check this original order.',
          );
      });
    return () => {
      canceled = true;
    };
  }, [menuId, orderId, accessToken]);
  if (!stripe || !secret) return <p role="status">{message}</p>;
  return (
    <Elements
      stripe={stripe}
      options={{
        clientSecret: secret,
        appearance: {
          theme: 'stripe',
          variables: {
            colorPrimary: '#4b3527',
            colorBackground: '#fffdf7',
            colorText: '#352d26',
            borderRadius: '3px',
          },
        },
      }}
    >
      <PaymentForm onUpdate={onUpdate} />
    </Elements>
  );
}
export function HostedBakery({
  view,
  expiresAt,
  publishableKey,
}: {
  view: 'Bakery dashboard' | 'Storefront';
  expiresAt: number;
  publishableKey: string;
}) {
  useEffect(() => {
    if (
      new URLSearchParams(location.search).has('payment_intent_client_secret')
    )
      history.replaceState(null, '', location.pathname);
  }, []);
  const runtime = useMemo<BakeryRuntime>(
    () => ({
      api: hostedApi,
      mediaCall: hostedMediaCall,
      imageTransfer: transferSharedImage,
      productImage: hostedImage,
      local: false,
      initialView: view,
      expiresAt,
      payment: (props) => (
        <HostedPayment
          key={props.orderId}
          {...props}
          publishableKey={publishableKey}
        />
      ),
    }),
    [view, expiresAt, publishableKey],
  );
  return <IntegratedBakery runtime={runtime} />;
}
