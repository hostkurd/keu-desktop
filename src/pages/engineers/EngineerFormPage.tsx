import { useEffect, useState } from 'react';
import {
  Alert, Badge, Button, Checkbox, Fieldset, Group, Loader, Modal, Paper, Select, SimpleGrid, Stack, Table, Tabs, Text,
  TextInput, Textarea, Title,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { IconArrowRight, IconArrowLeft, IconTrash } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer, Membership, Payment } from '../../lib/types';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Form values: ids as strings for the selects, '' for "not set". */
type Values = {
  keu_id: string;
  first_name: string;
  second_name: string;
  third_name: string;
  last_name: string;
  gender: string;
  birthdate: string;
  birthdate_estimated: boolean;
  blood_group: string;
  nationality_id: string;
  id_type_id: string;
  national_id: string;
  asaish_code: string;
  phone: string;
  email: string;
  address: string;
  city_id: string;
  branch_id: string;
  university_id: string;
  field_id: string;
  sub_field_id: string;
  graduation_year: string;
  rank_id: string;
  work_type_id: string;
  organization_id: string;
  join_date_suly: string;
  iraqi_id: string;
  join_date_iraq: string;
  languages: string[];
  languages_other: string;
  deceased: boolean;
  deceased_on: string;
  blacklisted: boolean;
  blacklist_reason: string;
};

const EMPTY: Values = {
  keu_id: '', first_name: '', second_name: '', third_name: '', last_name: '', gender: '', birthdate: '',
  birthdate_estimated: false, blood_group: '', nationality_id: '', id_type_id: '', national_id: '', asaish_code: '',
  phone: '', email: '', address: '', city_id: '', branch_id: '', university_id: '', field_id: '', sub_field_id: '',
  graduation_year: '', rank_id: '', work_type_id: '', organization_id: '', join_date_suly: '', iraqi_id: '',
  join_date_iraq: '', languages: [], languages_other: '', deceased: false, deceased_on: '', blacklisted: false,
  blacklist_reason: '',
};

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

function toValues(e: Engineer): Values {
  const out = { ...EMPTY };
  for (const key of Object.keys(EMPTY) as (keyof Values)[]) {
    const value = (e as unknown as Record<string, unknown>)[key];
    if (key === 'languages') out.languages = e.languages.map(String);
    else if (typeof EMPTY[key] === 'boolean') (out as Record<string, unknown>)[key] = Boolean(value);
    else (out as Record<string, unknown>)[key] = str(value);
  }
  return out;
}

const INT_FIELDS: (keyof Values)[] = ['keu_id', 'gender', 'nationality_id', 'id_type_id', 'city_id', 'branch_id', 'university_id',
  'field_id', 'sub_field_id', 'graduation_year', 'rank_id', 'work_type_id', 'organization_id'];

/** What the API expects: the whole form, empty values as null. */
function toPayload(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.map(Number);
    else if (value.trim() === '') out[key] = null;
    else out[key] = INT_FIELDS.includes(key as keyof Values) ? Number(value) : value.trim();
  }
  return out;
}

export function EngineerFormPage() {
  const { id } = useParams();
  const isNew = id === undefined;
  const engineerId = Number(id);
  const { t, dir } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = isNew ? can('engineers.create') : can('engineers.edit');

  const form = useForm<Values>({ initialValues: EMPTY });

  const engineer = useQuery({
    queryKey: ['engineer', engineerId],
    queryFn: () => api.get<Single<Engineer>>(`/engineers/${engineerId}`).then((r) => r.data),
    enabled: !isNew,
  });
  const nextId = useQuery({
    queryKey: ['engineers', 'next-keu-id'],
    queryFn: () => api.get<Single<{ keu_id: number }>>('/engineers/next-keu-id').then((r) => r.data.keu_id),
    enabled: isNew && can('engineers.create'),
    staleTime: 0,
  });

  useEffect(() => {
    if (engineer.data) {
      form.setValues(toValues(engineer.data));
      form.resetDirty();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineer.data]);
  useEffect(() => {
    if (isNew && nextId.data && form.values.keu_id === '') form.setFieldValue('keu_id', String(nextId.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextId.data]);

  const submit = form.onSubmit(async (values) => {
    setSaving(true);
    try {
      const payload = toPayload(values);
      const saved = isNew
        ? await api.post<Single<Engineer>>('/engineers', payload)
        : await api.put<Single<Engineer>>(`/engineers/${engineerId}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['engineers'] });
      queryClient.setQueryData(['engineer', saved.data.id], saved.data);
      notifications.show({ color: 'teal', message: t('saved') });
      if (isNew) navigate(`/engineers/${saved.data.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const errors: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) errors[key] = e.field(key) ?? '';
        form.setErrors(errors);
        const first = Object.values(errors).find(Boolean);
        notifications.show({ color: 'red', title: t('error'), message: first ?? e.message });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        notifications.show({ color: 'red', message: e instanceof Error ? e.message : t('error') });
      }
    } finally {
      setSaving(false);
    }
  });

  const remove = async () => {
    await api.delete(`/engineers/${engineerId}`);
    await queryClient.invalidateQueries({ queryKey: ['engineers'] });
    notifications.show({ color: 'teal', message: t('deleted') });
    navigate('/engineers', { replace: true });
  };

  if (!isNew && engineer.isLoading) return <Loader />;
  if (!isNew && engineer.error) return <Alert color="red">{engineer.error.message}</Alert>;

  const field = Number(form.values.field_id) || null;
  const select = (key: keyof Values, label: string, data: { value: string; label: string }[], extra: object = {}) => (
    <Select label={label} data={data} searchable clearable={editable && form.values[key] !== ''} disabled={!editable} {...form.getInputProps(key)}
      onChange={(v) => form.setFieldValue(key, (v ?? '') as never)} {...extra} />
  );
  const text = (key: keyof Values, label: string, extra: object = {}) => (
    <TextInput label={label} readOnly={!editable} {...form.getInputProps(key)} {...extra} />
  );
  // Dates are typed and shown as YYYY-MM-DD in both languages.
  const date = (key: keyof Values, label: string) => (
    <DateInput label={label} valueFormat="YYYY-MM-DD" placeholder="YYYY-MM-DD" clearable readOnly={!editable} dir="ltr"
      {...form.getInputProps(key)} value={(form.values[key] as string) || null}
      onChange={(v) => form.setFieldValue(key, (v ?? '') as never)} />
  );
  const BackIcon = dir === 'rtl' ? IconArrowRight : IconArrowLeft;

  return (
    <Stack maw={1100}>
      <Group justify="space-between">
        <Group gap="xs">
          <Button variant="subtle" px="xs" onClick={() => navigate(-1)}><BackIcon size={18} /></Button>
          <Title order={2}>
            {isNew ? t('addEngineer') : engineer.data?.full_name}
          </Title>
          {engineer.data?.deceased && <Badge color="gray">{t('deceased')}</Badge>}
          {engineer.data?.blacklisted && <Badge color="red">{t('blacklisted')}</Badge>}
        </Group>
        {!isNew && can('engineers.delete') && (
          <Button color="red" variant="light" leftSection={<IconTrash size={16} />} onClick={() => setConfirmDelete(true)}>{t('delete')}</Button>
        )}
      </Group>

      <form onSubmit={submit}>
        <Stack>
          <Fieldset legend={t('personal')}>
            <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
              {text('keu_id', t('keuId'), { dir: 'ltr', withAsterisk: true })}
              {text('first_name', t('firstName'), { withAsterisk: true })}
              {text('second_name', t('secondName'))}
              {text('third_name', t('thirdName'))}
              {text('last_name', t('lastName'))}
              {select('gender', t('gender'), [{ value: '1', label: t('male') }, { value: '2', label: t('female') }], { searchable: false })}
              {date('birthdate', t('birthdate'))}
              {select('blood_group', t('bloodGroup'), BLOOD_GROUPS.map((b) => ({ value: b, label: b })), { searchable: false })}
              {select('nationality_id', t('nationality'), lookups.options('nationalities'))}
              {select('id_type_id', t('idType'), lookups.options('id-types'))}
              {text('national_id', t('nationalId'), { dir: 'ltr' })}
              {text('asaish_code', t('asaishCode'), { dir: 'ltr' })}
            </SimpleGrid>
            <Checkbox mt="sm" label={t('birthdateEstimated')} disabled={!editable} {...form.getInputProps('birthdate_estimated', { type: 'checkbox' })} />
          </Fieldset>

          <Fieldset legend={t('contact')}>
            <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
              {text('phone', t('phone'), { dir: 'ltr' })}
              {text('email', 'Email', { dir: 'ltr' })}
              {select('branch_id', t('branch'), lookups.options('branches'))}
              {select('city_id', t('city'), lookups.options('cities'))}
            </SimpleGrid>
            {text('address', t('address'), { mt: 'sm' })}
          </Fieldset>

          <Fieldset legend={t('education')}>
            <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
              {select('field_id', t('field'), lookups.options('fields', (f) => !f.parent_id), {
                withAsterisk: true,
                onChange: (v: string | null) => form.setValues({ field_id: v ?? '', sub_field_id: '' }),
              })}
              {select('sub_field_id', t('subField'), lookups.options('fields', (f) => field !== null && f.parent_id === field), { disabled: !editable || field === null })}
              {select('university_id', t('university'), lookups.options('universities'))}
              {text('graduation_year', t('graduationYear'), { dir: 'ltr' })}
              {select('rank_id', t('rank'), lookups.options('engineer-ranks'))}
              {select('work_type_id', t('workType'), lookups.options('work-types'))}
              {select('organization_id', t('organization'), lookups.options('organizations'))}
            </SimpleGrid>
            <Checkbox.Group mt="sm" label={t('languages')} {...form.getInputProps('languages')}>
              <Group mt={4}>
                {lookups.options('languages').map((l) => <Checkbox key={l.value} value={l.value} label={l.label} disabled={!editable} />)}
              </Group>
            </Checkbox.Group>
            {text('languages_other', t('languagesOther'), { mt: 'sm' })}
          </Fieldset>

          <Fieldset legend={t('membership')}>
            <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
              {date('join_date_suly', t('joinDateSuly'))}
              {text('iraqi_id', t('iraqiId'), { dir: 'ltr' })}
              {date('join_date_iraq', t('joinDateIraq'))}
              {date('deceased_on', t('deceasedOn'))}
            </SimpleGrid>
            <Group mt="sm">
              <Checkbox label={t('deceased')} disabled={!editable} {...form.getInputProps('deceased', { type: 'checkbox' })} />
              <Checkbox label={t('blacklisted')} disabled={!editable} {...form.getInputProps('blacklisted', { type: 'checkbox' })} />
            </Group>
            {form.values.blacklisted && <Textarea mt="sm" label={t('blacklistReason')} readOnly={!editable} {...form.getInputProps('blacklist_reason')} />}
          </Fieldset>

          {editable && (
            <Group>
              <Button type="submit" loading={saving}>{t('save')}</Button>
              <Button variant="default" onClick={() => navigate(-1)}>{t('cancel')}</Button>
            </Group>
          )}
        </Stack>
      </form>

      {!isNew && <EngineerTabs engineerId={engineerId} />}

      <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('confirmDelete')} centered>
        <Text mb="md">{engineer.data?.full_name} (<span className="ltr">{engineer.data?.keu_id}</span>)</Text>
        <Group>
          <Button color="red" onClick={() => void remove()}>{t('delete')}</Button>
          <Button variant="default" onClick={() => setConfirmDelete(false)}>{t('cancel')}</Button>
        </Group>
      </Modal>
    </Stack>
  );
}

/** The engineer's bureaus and payments, when the user may see them. */
function EngineerTabs({ engineerId }: { engineerId: number }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const showBureaus = can('bureaus.view');
  const showPayments = can('payments.engineers.view');

  const bureaus = useQuery({
    queryKey: ['engineer', engineerId, 'bureaus'],
    queryFn: () => api.get<Single<{ memberships: Membership[]; owned: { id: number; keu_id: number; name: string }[] }>>(`/engineers/${engineerId}/bureaus`).then((r) => r.data),
    enabled: showBureaus,
  });
  const payments = useQuery({
    queryKey: ['engineer', engineerId, 'payments'],
    queryFn: () => api.get<Page<Payment>>(`/engineers/${engineerId}/payments`, { per_page: 200 }),
    enabled: showPayments,
  });

  if (!showBureaus && !showPayments) return null;

  return (
    <Paper withBorder p="md">
      <Tabs defaultValue={showBureaus ? 'bureaus' : 'payments'}>
        <Tabs.List>
          {showBureaus && <Tabs.Tab value="bureaus">{t('engineerBureaus')}</Tabs.Tab>}
          {showPayments && <Tabs.Tab value="payments">{t('payments')}</Tabs.Tab>}
        </Tabs.List>

        {showBureaus && (
          <Tabs.Panel value="bureaus" pt="sm">
            {bureaus.data && bureaus.data.owned.length > 0 && (
              <Text mb="xs">{t('owns')}: {bureaus.data.owned.map((b) => `${b.name} (${b.keu_id})`).join('، ')}</Text>
            )}
            {bureaus.data && bureaus.data.memberships.length === 0 && bureaus.data.owned.length === 0 && <Text c="dimmed">{t('noResults')}</Text>}
            {bureaus.data && bureaus.data.memberships.length > 0 && (
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('bureaus')}</Table.Th><Table.Th>{t('role')}</Table.Th>
                    <Table.Th>{t('joinedOn')}</Table.Th><Table.Th>{t('leftOn')}</Table.Th><Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {bureaus.data.memberships.map((m) => (
                    <Table.Tr key={m.id}>
                      <Table.Td>{m.bureau?.name} (<span className="ltr">{m.bureau?.keu_id}</span>)</Table.Td>
                      <Table.Td>{lookups.label('bureau-member-roles', m.role_id)}</Table.Td>
                      <Table.Td><span className="ltr">{m.joined_on ?? ''}</span></Table.Td>
                      <Table.Td><span className="ltr">{m.left_on ?? ''}</span></Table.Td>
                      <Table.Td>{m.left_on === null ? <Badge variant="light">{t('current')}</Badge> : null}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Tabs.Panel>
        )}

        {showPayments && (
          <Tabs.Panel value="payments" pt="sm">
            {payments.data && payments.data.data.length === 0 && <Text c="dimmed">{t('noResults')}</Text>}
            {payments.data && payments.data.data.length > 0 && (
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('paidOn')}</Table.Th><Table.Th>{t('type')}</Table.Th><Table.Th>{t('forYear')}</Table.Th>
                    <Table.Th>{t('amount')}</Table.Th><Table.Th>{t('receiptNo')}</Table.Th><Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {payments.data.data.map((p) => (
                    <Table.Tr key={p.id} c={p.voided ? 'dimmed' : undefined}>
                      <Table.Td><span className="ltr">{p.paid_on}</span></Table.Td>
                      <Table.Td>{lookups.label('payment-types', p.type_id)}</Table.Td>
                      <Table.Td>{p.for_year ?? ''}</Table.Td>
                      <Table.Td><span className="ltr">{number(p.amount)} {p.currency}</span></Table.Td>
                      <Table.Td><span className="ltr">{p.receipt_no ?? ''}</span></Table.Td>
                      <Table.Td>{p.voided && <Badge color="red" variant="light">{t('voided')}</Badge>}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Tabs.Panel>
        )}
      </Tabs>
    </Paper>
  );
}
