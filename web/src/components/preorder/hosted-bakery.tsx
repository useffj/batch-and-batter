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
  createHostedClient,
  hostedImage,
} from '../../lib/preorder/hosted-client';
import { transferSharedImage } from '../../lib/admin/image-transfer';
import type { BakeryRuntime } from '../../lib/preorder/runtime';
import { preorderSignIn } from '../../lib/admin/login-destination';
type PaymentProps = Parameters<NonNullable<BakeryRuntime['payment']>>[0] & {
  publishableKey: string;
  api: BakeryRuntime['api'];
  onActivity: (active: boolean) => void;
};
function PaymentForm({
  onUpdate,
  onActivity,
}: {
  onUpdate: () => Promise<void>;
  onActivity: (active: boolean) => void;
}) {
  const stripe = useStripe(),
    elements = useElements(),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [submitted, setSubmitted] = useState(false),
    [message, setMessage] = useState('');
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current || !stripe || !elements) return;
        lock.current = true;
        setBusy(true);
        setSubmitted(true);
        onActivity(true);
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
          if (
            error?.type === 'card_error' ||
            error?.type === 'validation_error'
          ) {
            // Only a definite card/validation failure followed by a successful
            // original-order status check may re-enable this same payment.
            lock.current = false;
            setSubmitted(false);
          }
        } catch {
          setMessage(
            'Payment confirmation is uncertain. Check the original payment status.',
          );
        } finally {
          // A failed status lookup must never invite another confirmation.
          // Reauthentication recovers this same order through the server first.
          setBusy(false);
          onActivity(false);
        }
      }}
    >
      <PaymentElement options={{ layout: 'tabs' }} />
      <p className="fine">Stripe test mode. Use test card details only.</p>
      {message && <p role="status">{message}</p>}
      <button
        className="primary"
        disabled={busy || submitted || !stripe || !elements}
      >
        {busy
          ? 'Confirming payment…'
          : submitted
            ? 'Check the original payment status'
            : 'Pay for this test order'}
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
  api,
  onActivity,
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
    api<{ clientSecret?: string }>('payment-action', {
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
  }, [menuId, orderId, accessToken, api]);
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
      <PaymentForm onUpdate={onUpdate} onActivity={onActivity} />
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
  const [sessionExpired, setSessionExpired] = useState(false),
    [paymentActive, setPaymentActive] = useState(false);
  const client = useMemo(
    () => createHostedClient(expiresAt, () => setSessionExpired(true)),
    [expiresAt],
  );
  useEffect(() => {
    const timer = window.setTimeout(
      client.expire,
      Math.max(0, expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [client, expiresAt]);
  useEffect(() => {
    if (
      new URLSearchParams(location.search).has('payment_intent_client_secret')
    )
      history.replaceState(null, '', location.pathname);
  }, []);
  const runtime = useMemo<BakeryRuntime>(
    () => ({
      api: client.api,
      mediaCall: client.mediaCall,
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
          api={client.api}
          onActivity={setPaymentActive}
        />
      ),
    }),
    [view, expiresAt, publishableKey, client],
  );
  // Leave an in-progress Stripe challenge mounted. Reauthenticate only after
  // it returns; neither timer expiry nor polling can cancel the challenge.
  if (sessionExpired && !paymentActive)
    return <ExpiredPreorderSession view={view} />;
  return <IntegratedBakery runtime={runtime} />;
}
export function ExpiredPreorderSession({
  view,
}: {
  view: 'Bakery dashboard' | 'Storefront';
}) {
  return (
    <main className="admin-login">
      <section className="admin-card">
        <p className="admin-eyebrow">Batch &amp; Batter · Private test</p>
        <h1>Sign in to continue.</h1>
        <p role="status">Your 15-minute administrator session has expired.</p>
        <p>
          Your original order is saved in this tab. After signing in, we’ll
          check its payment status. Do not start another order or pay again.
        </p>
        <a href={preorderSignIn(view)}>Sign in and return</a>
      </section>
    </main>
  );
}
