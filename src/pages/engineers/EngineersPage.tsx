import { useEffect, useState } from 'react';
import { Badge, Button, Group, Loader, Pagination, Paper, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { EngineerRow } from '../../lib/types';

const PER_PAGE = 50;

export function EngineersPage() {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const navigate = useNavigate();
  // Search and filters live in the address, so "back" from an engineer returns to the same list.
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [debouncedQ] = useDebouncedValue(q, 350);
  const page = Number(params.get('page') ?? '1') || 1;
  const branch = params.get('branch');
  const field = params.get('field');

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if ((params.get('q') ?? '') !== debouncedQ) update({ q: debouncedQ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const list = useQuery({
    queryKey: ['engineers', params.toString()],
    queryFn: () => api.get<Page<EngineerRow>>('/engineers', {
      q: params.get('q'),
      page,
      per_page: PER_PAGE,
      'filter[branch_id]': branch,
      'filter[field_id]': field,
    }),
    placeholderData: keepPreviousData,
  });

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{t('engineers')}</Title>
        {can('engineers.create') && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => navigate('/engineers/new')}>{t('addEngineer')}</Button>
        )}
      </Group>

      <Group align="end">
        <TextInput
          style={{ flex: 1, minWidth: 240 }}
          leftSection={<IconSearch size={16} />}
          placeholder={t('searchEngineers')}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          rightSection={list.isFetching ? <Loader size="xs" /> : null}
          autoFocus
        />
        <Select w={180} label={t('branch')} placeholder={t('all')} clearable searchable data={lookups.options('branches')}
          value={branch} onChange={(v) => update({ branch: v })} />
        <Select w={220} label={t('field')} placeholder={t('all')} clearable searchable
          data={lookups.options('fields', (f) => !f.parent_id)} value={field} onChange={(v) => update({ field: v })} />
      </Group>

      <Paper withBorder>
        <Table striped highlightOnHover verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('keuId')}</Table.Th>
              <Table.Th>{t('fullName')}</Table.Th>
              <Table.Th>{t('field')}</Table.Th>
              <Table.Th>{t('branch')}</Table.Th>
              <Table.Th>{t('phone')}</Table.Th>
              <Table.Th>{t('status')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {list.data?.data.map((e) => (
              <Table.Tr key={e.id} className="clickable-row" onClick={() => navigate(`/engineers/${e.id}`)}>
                <Table.Td><span className="ltr">{e.keu_id}</span></Table.Td>
                <Table.Td>{e.full_name}</Table.Td>
                <Table.Td>{lookups.label('fields', e.field_id)}</Table.Td>
                <Table.Td>{lookups.label('branches', e.branch_id)}</Table.Td>
                <Table.Td><span className="ltr">{e.phone ?? ''}</span></Table.Td>
                <Table.Td>
                  <Group gap={4}>
                    {e.deceased && <Badge color="gray" variant="light">{t('deceased')}</Badge>}
                    {e.blacklisted && <Badge color="red" variant="light">{t('blacklisted')}</Badge>}
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        {list.data && list.data.data.length === 0 && <Text c="dimmed" ta="center" p="md">{t('noResults')}</Text>}
        {list.isLoading && <Group justify="center" p="md"><Loader /></Group>}
      </Paper>

      {list.data && (
        <Group justify="space-between">
          <Text c="dimmed" size="sm">{t('total')}: {number(list.data.meta.total)}</Text>
          {list.data.meta.last_page > 1 && (
            <Pagination total={list.data.meta.last_page} value={page} onChange={(p) => update({ page: String(p) })} />
          )}
        </Group>
      )}
    </Stack>
  );
}
